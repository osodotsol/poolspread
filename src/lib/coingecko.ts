import { z } from "zod";
import { cached, invalidate } from "./cache";
import { BoundedTtlMap, lastGood, type MetaSource } from "./lastGood";
import { coinMapPersistence } from "./persist";
import { mapLimit } from "./queue";
import { readEnv } from "./env";

const BASE = "https://pro-api.coingecko.com/api/v3";

export class UpstreamError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Default upstream timeout. Only the full coin list (a ~20.8k-entry metadata download) gets a longer one. */
const DEFAULT_TIMEOUT_MS = 15_000;
export const COIN_LIST_TIMEOUT_MS = 45_000;
const isAbort = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

/** Outbound CoinGecko requests made by this process today (UTC). Used only as a quota governor for AUTOMATIC refreshes. */
const usage = { day: "", n: 0 };
export function cgCallsToday(now = Date.now()): number {
  return usage.day === new Date(now).toISOString().slice(0, 10) ? usage.n : 0;
}
function countCall() {
  const day = new Date().toISOString().slice(0, 10);
  if (usage.day !== day) { usage.day = day; usage.n = 0; }
  usage.n += 1;
}

async function cgGet(path: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<unknown> {
  const { coingeckoKey } = readEnv();
  if (!coingeckoKey) throw new UpstreamError(503, "CoinGecko API key is not configured on the server");
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    countCall();
    try {
      res = await fetch(BASE + path, {
        headers: { "x-cg-pro-api-key": coingeckoKey, accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
    } catch {
      throw new UpstreamError(504, "CoinGecko request failed or timed out"); // never surface the underlying error (may contain the URL)
    }
    if (res.status === 429 && attempt === 0) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    if (!res.ok) throw new UpstreamError(res.status, `CoinGecko ${res.status}`); // never echo URL/headers
    // The timeout also covers reading the body. An abort while reading is a timeout, not a provider error;
    // a body that is not JSON is an invalid response. (Before, both escaped as a generic provider error.)
    try { return await res.json(); }
    catch (e) {
      if (isAbort(e)) throw new UpstreamError(504, "CoinGecko response timed out");
      throw new InvalidResponseError("CoinGecko returned unreadable JSON");
    }
  }
  throw new UpstreamError(429, "CoinGecko rate limited");
}

/** Fixed, non-sensitive reasons a CoinGecko request did not produce usable data. */
export type UpstreamCode = "rate_limited" | "timeout" | "upstream_error" | "invalid_response" | "not_configured";
export function classifyUpstream(e: unknown): UpstreamCode {
  if (e instanceof UpstreamError) {
    if (e.status === 429) return "rate_limited";
    if (e.status === 504) return "timeout";
    if (e.status === 503) return "not_configured";
    return "upstream_error";
  }
  if (e instanceof z.ZodError || e instanceof SyntaxError || e instanceof InvalidResponseError) return "invalid_response";
  return "upstream_error";
}
export class InvalidResponseError extends Error {}

/* ---------- schemas (GeckoTerminal-style on-chain API) ---------- */
const num = z.union([z.string(), z.number(), z.null()]).transform((v) => (v == null ? null : Number(v)));
const rel = z.object({ data: z.object({ id: z.string() }).nullable() });
const txBucket = z.object({ buys: z.number(), sells: z.number() }).partial().passthrough();

export const PoolSchema = z.object({
  id: z.string(),
  attributes: z.object({
    address: z.string(),
    name: z.string(),
    pool_created_at: z.string().nullable().optional(),
    base_token_price_usd: num,
    quote_token_price_usd: num,
    reserve_in_usd: num,
    volume_usd: z.object({ m5: num, h1: num, h24: num }).passthrough(),
    transactions: z.object({ m5: txBucket, h1: txBucket, h24: txBucket }).passthrough(),
  }).passthrough(),
  relationships: z.object({ base_token: rel, quote_token: rel, dex: rel }),
});
export const PoolListSchema = z.object({
  data: z.array(PoolSchema),
  included: z.array(z.object({ id: z.string(), type: z.string(), attributes: z.object({ name: z.string() }).passthrough() }).passthrough()).optional(),
});
export const TradesSchema = z.object({
  data: z.array(z.object({ attributes: z.object({ block_timestamp: z.string(), kind: z.string() }).passthrough() })),
});
export const TokenMultiSchema = z.object({
  data: z.array(z.object({ attributes: z.object({
    address: z.string(), name: z.string(), symbol: z.string(), decimals: z.number(),
    coingecko_coin_id: z.string().nullable().optional(), price_usd: num.optional(),
    image_url: z.string().nullable().optional(),
  }).passthrough() })),
});

/* ---------- normalised model ---------- */
export interface PoolInfo {
  address: string;
  name: string;
  dexId: string;
  dexName: string;
  baseMint: string;
  quoteMint: string;
  basePriceUsd: number | null;
  reserveUsd: number | null;
  volumeUsd: { m5: number | null; h1: number | null; h24: number | null };
  txCount: { m5: number; h1: number; h24: number };
  createdAt: string | null;
  fetchedAt: number;
}
const mintOf = (id: string) => id.replace(/^solana_/, "");
const count = (b: { buys?: number; sells?: number }) => (b.buys ?? 0) + (b.sells ?? 0);

export function normalizePools(raw: unknown, now = Date.now()): PoolInfo[] {
  return normalizePoolsDetailed(raw, now).pools;
}
/** Same as normalizePools, but also reports how many pool rows were unusable (missing token/dex relationships). */
export function normalizePoolsDetailed(raw: unknown, now = Date.now()): { pools: PoolInfo[]; dropped: number } {
  const parsed = PoolListSchema.parse(raw);
  let dropped = 0;
  const dexNames = new Map((parsed.included ?? []).filter((i) => i.type === "dex").map((d) => [d.id, d.attributes.name]));
  const pools = parsed.data.flatMap((p) => {
    const r = p.relationships;
    if (!r.base_token.data || !r.quote_token.data || !r.dex.data) { dropped++; return []; }
    const a = p.attributes;
    return [{
      address: a.address, name: a.name, dexId: r.dex.data.id, dexName: dexNames.get(r.dex.data.id) ?? r.dex.data.id,
      baseMint: mintOf(r.base_token.data.id), quoteMint: mintOf(r.quote_token.data.id),
      basePriceUsd: a.base_token_price_usd, reserveUsd: a.reserve_in_usd,
      volumeUsd: { m5: a.volume_usd.m5, h1: a.volume_usd.h1, h24: a.volume_usd.h24 },
      txCount: { m5: count(a.transactions.m5), h1: count(a.transactions.h1), h24: count(a.transactions.h24) },
      createdAt: a.pool_created_at ?? null, fetchedAt: now,
    }];
  });
  return { pools, dropped };
}

export function latestTradeTimestamp(raw: unknown): number | null {
  const t = TradesSchema.parse(raw).data.map((d) => Date.parse(d.attributes.block_timestamp));
  // A trade whose time cannot be read must not be skipped: that could hide the newest trade and fake inactivity.
  if (t.some((x) => !Number.isFinite(x))) throw new InvalidResponseError("unreadable trade timestamp");
  return t.length ? Math.max(...t) : null; // null = the response contained no trades
}

/* ---------- fetchers (cached; keys stay server-side) ---------- */
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isMint = (s: string) => MINT_RE.test(s);

/** Pools where the token is the BASE asset. Pools listing it as the quote asset are not price-comparable. */
export const baseSideOnly = (pools: PoolInfo[], mint: string) => pools.filter((p) => p.baseMint === mint);

export const tokenPoolsDetailed = (mint: string) =>
  cached(`cg:tp:${mint}`, 30_000, async () => {
    const r = normalizePoolsDetailed(await cgGet(`/onchain/networks/solana/tokens/${mint}/pools?include=dex&sort=h24_volume_usd_desc&page=1`));
    return { pools: baseSideOnly(r.pools, mint), dropped: r.dropped };
  });
export const tokenPools = async (mint: string) => (await tokenPoolsDetailed(mint)).pools;

export const topPoolsDetailed = (page: number) =>
  cached(`cg:top:${page}`, 60_000, async () =>
    normalizePoolsDetailed(await cgGet(`/onchain/networks/solana/pools?include=dex&sort=h24_volume_usd_desc&page=${page}`)));
export const topPools = async (page: number) => (await topPoolsDetailed(page)).pools;

export const poolLastTrade = (pool: string) =>
  cached(`cg:tr:${pool}`, 15_000, async () =>
    latestTradeTimestamp(await cgGet(`/onchain/networks/solana/pools/${pool}/trades`)));

/**
 * Pool freshness as evaluated from CoinGecko's trades endpoint.
 *  known   : the request succeeded and parsed; lastTradeMs is the newest trade, or null if the response held no trades.
 *  unknown : the request failed or returned unusable data. Nothing is asserted about market activity.
 * Never throws and never caches a failure.
 */
export type PoolFreshness = { status: "known"; lastTradeMs: number | null } | { status: "unknown"; reason: UpstreamCode };
export async function poolFreshness(pool: string): Promise<PoolFreshness> {
  try { return { status: "known", lastTradeMs: await poolLastTrade(pool) }; }
  catch (e) { return { status: "unknown", reason: classifyUpstream(e) }; }
}

/** Identity metadata: changes rarely, safe to cache for hours. */
export interface TokenIdentity { address: string; name: string; symbol: string; decimals: number; coingeckoId: string | null; imageUrl: string | null }
/** Identity plus CoinGecko's token price. The price is market data: it is never served from the identity cache. */
export interface TokenMeta extends TokenIdentity { priceUsd: number | null; priceFetchedAt: number }

export const IDENTITY_TTL_MS = 6 * 3_600_000;
export const IDENTITY_MAX_ENTRIES = 2_000;
const identities = new BoundedTtlMap<TokenIdentity>(IDENTITY_MAX_ENTRIES, IDENTITY_TTL_MS);

async function fetchTokenMulti(mints: string[]): Promise<TokenMeta[]> {
  const out: TokenMeta[] = [];
  for (let i = 0; i < mints.length; i += 30) {
    const j = TokenMultiSchema.parse(await cgGet(`/onchain/networks/solana/tokens/multi/${mints.slice(i, i + 30).join(",")}`));
    const at = Date.now();
    for (const t of j.data) {
      const a = t.attributes;
      const id: TokenIdentity = { address: a.address, name: a.name, symbol: a.symbol, decimals: a.decimals, coingeckoId: a.coingecko_coin_id ?? null, imageUrl: a.image_url ?? null };
      identities.set(id.address, id);
      out.push({ ...id, priceUsd: a.price_usd ?? null, priceFetchedAt: at });
    }
  }
  return out;
}

/**
 * Names, symbols and logos for many mints (used by the scan). Served per mint from a bounded 6 h cache; only the
 * mints not yet known are requested, and concurrent requests for the same set share one download.
 */
export async function tokenIdentities(mints: string[]): Promise<{ items: TokenIdentity[]; fromCache: number; fetched: number }> {
  const missing = mints.filter((m) => !identities.get(m));
  if (missing.length) await cached(`cg:tm:${missing.join(",")}`, 30_000, () => fetchTokenMulti(missing));
  const items = mints.flatMap((m) => { const v = identities.get(m); return v ? [v] : []; });
  return { items, fromCache: mints.length - missing.length, fetched: missing.length };
}

/** One token with its CoinGecko price. Cached 30 s, like pool data; priceFetchedAt says how old the price is. */
export const tokenMetaLive = (mint: string) =>
  cached(`cg:tml:${mint}`, 30_000, async (): Promise<TokenMeta | null> => (await fetchTokenMulti([mint]))[0] ?? null);

export const solUsd = () =>
  cached("cg:sol", 30_000, async () => {
    const j = z.object({ solana: z.object({ usd: z.number().positive().finite() }) }).parse(await cgGet("/simple/price?ids=solana&vs_currencies=usd"));
    return String(j.solana.usd);
  });

/* ---------- RWA discovery: CoinGecko categories x Solana platform mints ---------- */
export const RWA_CATEGORIES = [
  "xstocks-ecosystem", "ondo-tokenized-assets", "tokenized-stock", "tokenized-gold",
  "real-world-assets-rwa", "tokenized-treasuries", "tokenized-exchange-traded-funds-etfs", "tokenized-commodities",
] as const;

export interface RwaToken { mint: string; symbol: string; name: string; category: string; marketCap: number | null; volume24h: number | null }

/** Freshness of the coin-list metadata behind the tokenized-asset scan. */
export interface CoinListStatus { source: MetaSource; fetchedAt: number; refreshError?: UpstreamCode }
export interface RwaResult { tokens: RwaToken[]; failures: UpstreamCode[]; coinList: CoinListStatus }

export const COIN_LIST_TTL_MS = 24 * 3_600_000;
export const COIN_LIST_RETRY_AFTER_FAILURE_MS = 5 * 60_000;
/**
 * CoinGecko id -> Solana mint, built from the full coin list (~20.8k coins, often 10-40 s to download).
 * Metadata only: which coin is which Solana mint. Kept for 24 h; if a refresh fails the previous list is served as
 * "stale" with the reason; concurrent scans share one download. Only the Solana mints are kept (bounded memory).
 */
export const solanaCoinMints = lastGood<Map<string, string>>({
  ttlMs: COIN_LIST_TTL_MS,
  retryAfterFailureMs: COIN_LIST_RETRY_AFTER_FAILURE_MS,
  classify: (e) => classifyUpstream(e),
  persist: coinMapPersistence(),
  load: async () => {
    const list = z.array(z.object({ id: z.string(), platforms: z.record(z.string(), z.string().nullable()).optional() }))
      .parse(await cgGet("/coins/list?include_platform=true", COIN_LIST_TIMEOUT_MS));
    const solMint = new Map<string, string>();
    for (const c of list) { const m = c.platforms?.solana; if (m) solMint.set(c.id, m); }
    // an empty list is not a successful refresh: it must never replace a good copy
    if (solMint.size === 0) throw new InvalidResponseError("coin list contained no Solana tokens");
    return solMint;
  },
});

const loadRwa = async (): Promise<RwaResult> => {
  const cl = await solanaCoinMints.get();
  const solMint = cl.value;
  const coinList: CoinListStatus = { source: cl.source, fetchedAt: cl.fetchedAt, ...(cl.refreshError ? { refreshError: cl.refreshError as UpstreamCode } : {}) };
  const found = new Map<string, RwaToken>();
  const failures: UpstreamCode[] = [];
  await mapLimit([...RWA_CATEGORIES], 3, async (cat) => {
    for (let page = 1; page <= 2; page++) {
      let rows: { id: string; symbol: string; name: string; market_cap?: number | null; total_volume?: number | null }[];
      try {
        rows = z.array(z.object({ id: z.string(), symbol: z.string(), name: z.string(),
          market_cap: z.number().nullable().optional(), total_volume: z.number().nullable().optional() }))
          .parse(await cgGet(`/coins/markets?vs_currency=usd&category=${cat}&per_page=250&page=${page}`));
      } catch (e) { failures.push(classifyUpstream(e)); break; } // keep the other categories; the failure is reported
      for (const r of rows) {
        const mint = solMint.get(r.id);
        if (mint && !found.has(mint)) found.set(mint, { mint, symbol: r.symbol.toUpperCase(), name: r.name, category: cat, marketCap: r.market_cap ?? null, volume24h: r.total_volume ?? null });
      }
      if (rows.length < 250) break;
    }
  });
  if (failures.length === RWA_CATEGORIES.length) throw new UpstreamError(failures[0] === "rate_limited" ? 429 : failures[0] === "timeout" ? 504 : 502, "all RWA category requests failed");
  return { tokens: [...found.values()], failures, coinList };
};
/**
 * Cached for an hour only when complete and built from a non-stale coin list: anything else is returned once and then
 * forgotten. A cache hit reports the coin list as "cached" (never "fresh").
 */
export async function rwaTokensDetailed(): Promise<RwaResult> {
  const started = Date.now();
  const r = await cached("cg:rwa", 3_600_000, loadRwa);
  if (r.failures.length || r.coinList.source === "stale") invalidate("cg:rwa");
  const reused = r.coinList.source === "fresh" && r.coinList.fetchedAt < started;
  return reused ? { ...r, coinList: { ...r.coinList, source: "cached" } } : r;
}
export const rwaTokens = async () => (await rwaTokensDetailed()).tokens;
