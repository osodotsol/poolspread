import { baseSideOnly, cgCallsToday, classifyUpstream, poolFreshness, tokenMetaLive, tokenPools, type TokenMeta, type UpstreamCode } from "../coingecko";
import { classifyFreshness, flagPools, scan, STALE_TRADE_MS, type FlaggedPool } from "../discovery";
import { quoteTwoLeg, QUOTE_TTL_MS } from "../quoteService";
import { jupiterBacklog } from "../jupiter";
import { inspectMint } from "../solana";
import { assertSameOrigin, clientKey, fail, json, rateLimit, RequestError } from "./http";
import { CompareBody, MintParam, QuoteBody, ScanQuery } from "./validate";
import { mapLimit } from "../queue";

export const ATTRIBUTION = {
  text: "Market data by CoinGecko and GeckoTerminal",
  links: { coingecko: "https://www.coingecko.com/en/api", geckoterminal: "https://www.geckoterminal.com" },
};
export const DISCLOSURES = [
  "Not investment advice and not a profit forecast. Quotes are snapshots that expire in about 30 seconds.",
  "The two legs are separate transactions. Prices, slippage, MEV and failed transactions can make the second leg fill differently from its quote.",
  "Pool fees are already included in quoted outputs; network costs are estimated separately and exclude tips, MEV and refundable account rent.",
  "A route is pool-exact only when Jupiter's route plan proves one 100% hop through the CoinGecko pool address. Anything else is DEX-restricted and rejected.",
];

async function loadPools(mint: string): Promise<FlaggedPool[]> {
  return flagPools(baseSideOnly(await tokenPools(mint), mint));
}

/** Unauthenticated GETs fan out to CoinGecko / Solana RPC, so they are throttled too. */
function throttleGet(req: Request) {
  if (!rateLimit(`g:${clientKey(req)}`, 120, 60_000)) throw new RequestError("rate_limited", 429);
  // Automatic refreshes (x-ps-poll: 1) pause once this process has used its share of the CoinGecko plan for the day;
  // a person pressing Refresh or opening a token is never blocked by this.
  if (req.headers.get("x-ps-poll") === "1" && cgCallsToday() > POLL_DAILY_CALL_BUDGET) throw new RequestError("poll_paused", 429);
}
/** ~300k CoinGecko calls a month (60% of the 500k plan) if sustained: the other 40% is headroom for people and tests. */
export const POLL_DAILY_CALL_BUDGET = 10_000;
const MAX_JUPITER_BACKLOG = 12;

/** Concurrent identical scans share one run (single-flight). Nothing is kept once it settles, so results are never reused as "fresh". */
const scansInFlight = new Map<string, ReturnType<typeof scan>>();
function sharedScan(mode: "top" | "rwa", limit: number) {
  const key = `${mode}:${limit}`;
  let p = scansInFlight.get(key);
  if (!p) { p = scan(mode, limit).finally(() => scansInFlight.delete(key)); scansInFlight.set(key, p); }
  return p;
}

export async function handleScan(req: Request): Promise<Response> {
  try {
    throttleGet(req);
    const q = ScanQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!q.success) throw new RequestError("invalid_query");
    const r = await sharedScan(q.data.mode, q.data.limit);
    const body = { ...r, mode: q.data.mode, fetchedAt: Date.now(), attribution: ATTRIBUTION };
    if (r.status !== "failed") return json(body); // complete or partial: 200, the frontend must read `status` / `issues`
    // failed: same HTTP codes and `error` codes as before, plus the structured report
    const codes = r.issues.map((i) => i.code);
    if (codes.includes("not_configured")) return json({ ...body, error: "service_not_configured" }, 503);
    if (codes.length && codes.every((c) => c === "rate_limited")) return json({ ...body, error: "upstream_rate_limited" }, 503, { "retry-after": "10" });
    return json({ ...body, error: "upstream_error" }, 502);
  } catch (e) { return fail(e); }
}

export async function handleToken(_req: Request, mint: string): Promise<Response> {
  try {
    throttleGet(_req);
    if (!MintParam.safeParse(mint).success) throw new RequestError("invalid_mint");
    // a failed metadata/price lookup is reported (metaError), never presented as "this token has no price"
    const metaP: Promise<{ meta: TokenMeta | null; metaError: UpstreamCode | null }> =
      tokenMetaLive(mint).then((meta) => ({ meta, metaError: null }), (e) => ({ meta: null, metaError: classifyUpstream(e) }));
    const [pools, { meta, metaError }] = await Promise.all([loadPools(mint), metaP]);
    const trades = await mapLimit(pools.slice(0, 8), 4, (p) => poolFreshness(p.address));
    const now = Date.now();
    // stale is true/false only when freshness was evaluated; null (+ freshness "unknown") when the check failed or was not run
    const withFresh = pools.map((p, i) => {
      const f = classifyFreshness(i < trades.length ? trades[i] : null, now);
      return { ...p, lastTradeMs: f.lastTradeMs, stale: f.state === "unknown" ? null : f.state === "stale", freshness: f.state, freshnessReason: f.reason };
    });
    return json({ mint, meta, metaError, pools: withFresh, staleAfterMs: STALE_TRADE_MS, fetchedAt: now, attribution: ATTRIBUTION });
  } catch (e) { return fail(e); }
}

export async function handleRisk(_req: Request, mint: string): Promise<Response> {
  try {
    throttleGet(_req);
    if (!MintParam.safeParse(mint).success) throw new RequestError("invalid_mint");
    return json({ report: await inspectMint(mint) });
  } catch (e) {
    if (e instanceof Error && /not an SPL|not found/.test(e.message)) return json({ error: "not_a_token_mint" }, 422);
    return fail(e);
  }
}

async function parseBody<T>(req: Request, schema: { safeParse: (x: unknown) => { success: true; data: T } | { success: false } }): Promise<T> {
  assertSameOrigin(req);
  if (!rateLimit(`q:${clientKey(req)}`, 12, 60_000)) throw new RequestError("rate_limited", 429);
  // x-forwarded-for is client-controlled when the app is exposed directly, so also cap total quote traffic (Jupiter quota backstop)
  if (!rateLimit("q:global", 40, 60_000)) throw new RequestError("rate_limited", 429);
  if (jupiterBacklog() >= MAX_JUPITER_BACKLOG) throw new RequestError("busy", 503);
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) throw new RequestError("json_required", 415);
  const text = await req.text();
  if (text.length > 2_000) throw new RequestError("body_too_large", 413);
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new RequestError("invalid_json"); }
  const r = schema.safeParse(raw);
  if (!r.success) throw new RequestError("invalid_request");
  return r.data;
}

function pick(pools: FlaggedPool[], address: string): FlaggedPool {
  const p = pools.find((x) => x.address === address);
  if (!p) throw new RequestError("pool_not_in_token_group", 422); // pools are resolved server-side from CoinGecko, never from client labels
  return p;
}

export async function handleQuote(req: Request): Promise<Response> {
  try {
    const b = await parseBody(req, QuoteBody);
    const pools = await loadPools(b.mint);
    const r = await quoteTwoLeg({ mint: b.mint, buyPool: pick(pools, b.buyPool), sellPool: pick(pools, b.sellPool), sizeRaw: b.sizeUsd, taker: b.taker });
    return json({ ...r, disclosures: DISCLOSURES, quoteTtlMs: QUOTE_TTL_MS });
  } catch (e) { return fail(e); }
}

/** Per-pool executable round trip (buy then sell back through the SAME pool): how much of the displayed liquidity is tradeable at this size. */
export async function handleCompare(req: Request): Promise<Response> {
  try {
    const b = await parseBody(req, CompareBody);
    const pools = await loadPools(b.mint);
    const results = [];
    for (const addr of [...new Set(b.pools)]) { // sequential: Jupiter calls are serialized and rate limited anyway
      const p = pick(pools, addr);
      results.push(await quoteTwoLeg({ mint: b.mint, buyPool: p, sellPool: p, sizeRaw: b.sizeUsd, taker: b.taker }));
    }
    return json({ mint: b.mint, results, disclosures: DISCLOSURES, quoteTtlMs: QUOTE_TTL_MS });
  } catch (e) { return fail(e); }
}
