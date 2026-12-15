import { z } from "zod";
import { cached } from "./cache";
import { classifyRoute } from "./poolIdentity";
import { RateLimitedQueue } from "./queue";
import { readEnv } from "./env";
import { parseBigInt } from "./money";
import type { LegErrorKind, LegQuote, LegResult, RouteHop } from "./types";

const BUILD_URL = "https://api.jup.ag/swap/v2/build";
const hopSchema = z.object({
  swapInfo: z.object({ ammKey: z.string(), label: z.string(), inputMint: z.string(), outputMint: z.string(), inAmount: z.string(), outAmount: z.string() }),
  percent: z.number(), bps: z.number(), candidateSwaps: z.array(z.unknown()).optional(),
});
export const BuildSchema = z.object({
  inputMint: z.string(), outputMint: z.string(), inAmount: z.string(), outAmount: z.string(),
  otherAmountThreshold: z.string(), priceImpactPct: z.string(), swapMode: z.string().optional(),
  routePlan: z.array(hopSchema),
  computeBudgetInstructions: z.array(z.object({ data: z.string() }).passthrough()).default([]),
}).passthrough();

/** One serialized queue for all Jupiter traffic. Keyless = 0.5 RPS (docs) => >= 2s gap; +300ms margin. */
const queue = new RateLimitedQueue(gapFor(readEnv().jupiterRps));
export const _queueForTests = queue;
function gapFor(rps: number) { return Math.ceil(1000 / rps) + 300; }

export interface BuildParams {
  inputMint: string; outputMint: string; amount: bigint; dexLabel: string;
  taker: string; slippageBps?: number; maxAccounts?: number | null;
}

type RawOutcome = { ok: true; body: z.infer<typeof BuildSchema> } | { ok: false; kind: LegErrorKind; message: string };

export function mapError(status: number, body: unknown): { kind: LegErrorKind; message: string } {
  const msg = typeof (body as { error?: unknown })?.error === "string" ? (body as { error: string }).error : `HTTP ${status}`;
  if (status === 429) return { kind: "rate_limited", message: "Jupiter rate limit reached" };
  if (status === 400 && /insufficient liquidity/i.test(msg)) return { kind: "insufficient_liquidity", message: msg };
  if (status === 400 && /no routes? found/i.test(msg)) return { kind: "no_route", message: msg };
  if (status === 400) return { kind: "invalid_quote", message: msg };
  return { kind: "upstream_error", message: `Jupiter ${status}` };
}

export async function rawBuild(p: BuildParams): Promise<RawOutcome> {
  const env = readEnv();
  const q = new URLSearchParams({
    inputMint: p.inputMint, outputMint: p.outputMint, amount: p.amount.toString(), taker: p.taker,
    slippageBps: String(p.slippageBps ?? 50),
    dynamicSwap: "false", // keep venues identifiable: no on-chain split between candidates
    dexes: p.dexLabel,
  });
  if (p.maxAccounts) q.set("maxAccounts", String(p.maxAccounts));
  const headers: Record<string, string> = { accept: "application/json" };
  if (env.jupiterKey) headers["x-api-key"] = env.jupiterKey;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    let body: unknown;
    try {
      res = await queue.run(() => fetch(`${BUILD_URL}?${q}`, { headers, signal: AbortSignal.timeout(15000), cache: "no-store" }));
      body = await res.json().catch(() => null);
    } catch {
      // network failure / timeout: a leg-level error, never an exception that loses the whole evaluation
      return { ok: false, kind: "upstream_error", message: "Jupiter request failed or timed out" };
    }
    if (res.status === 429 && attempt === 0) {
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      const wait = Number.isFinite(reset) ? Math.min(Math.max(reset * 1000 - Date.now(), 1000), 8000) : 3000;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) return { ok: false, ...mapError(res.status, body) };
    const parsed = BuildSchema.safeParse(body);
    if (!parsed.success) return { ok: false, kind: "invalid_quote", message: "unexpected /build response shape" };
    return { ok: true, body: parsed.data };
  }
  return { ok: false, kind: "rate_limited", message: "Jupiter rate limit reached" };
}

/** Pure: raw /build body -> LegQuote (or an invalid-quote error). Instructions are never kept or signed. */
export function toLegQuote(
  body: z.infer<typeof BuildSchema>,
  want: { inputMint: string; outputMint: string; amount: bigint; poolAddress: string; dexLabel: string },
  maxAccounts: number | null,
  now = Date.now(),
): LegResult {
  const inAmount = parseBigInt(body.inAmount), outAmount = parseBigInt(body.outAmount), minOut = parseBigInt(body.otherAmountThreshold);
  if (inAmount === null || outAmount === null || minOut === null) return { ok: false, kind: "invalid_quote", message: "non-integer amounts in quote" };
  if (body.inputMint !== want.inputMint || body.outputMint !== want.outputMint) return { ok: false, kind: "invalid_quote", message: "quote mints differ from request" };
  if (inAmount !== want.amount) return { ok: false, kind: "invalid_quote", message: "quote inAmount differs from the requested raw amount" };
  const route: RouteHop[] = body.routePlan.map((h) => ({ ...h.swapInfo, percent: h.percent, bps: h.bps, candidateSwaps: h.candidateSwaps }));
  const identity = classifyRoute(route, { poolAddress: want.poolAddress, inputMint: want.inputMint, outputMint: want.outputMint });
  // integrity: a single-hop route must carry exactly the quote's totals, otherwise the response is internally inconsistent
  if (identity.status === "pool-exact" && (route[0].inAmount !== body.inAmount || route[0].outAmount !== body.outAmount))
    return { ok: false, kind: "invalid_quote", message: "route hop amounts disagree with quote totals" };
  let cu: bigint | null = null;
  const ix = body.computeBudgetInstructions[0];
  if (ix) {
    const buf = Buffer.from(ix.data, "base64");
    if (buf.length >= 9 && buf[0] === 3) cu = buf.readBigUInt64LE(1); // SetComputeUnitPrice
  }
  return { ok: true, quote: {
    inputMint: want.inputMint, outputMint: want.outputMint, inAmount, outAmount, minOutAmount: minOut,
    priceImpactPct: body.priceImpactPct, route, identity, computeUnitPrice: cu, dexLabel: want.dexLabel,
    attempts: [{ maxAccounts, hops: route.length, identity: identity.status }], quotedAt: now,
  } };
}

/** `maxAccounts` is NOT a documented pool selector. It is only a route-narrowing probe; the route proof decides. */
export const PROBE_LADDER: (number | null)[] = [16, 24, null];

export async function quoteLeg(p: BuildParams & { poolAddress: string }, ladder = PROBE_LADDER,
  build: (b: BuildParams) => Promise<RawOutcome> = rawBuild): Promise<LegResult> {
  const attempts: LegQuote["attempts"] = [];
  let best: LegQuote | null = null;
  let lastErr: { kind: LegErrorKind; message: string } | null = null;
  for (const ma of ladder) {
    const raw = await build({ ...p, maxAccounts: ma });
    if (!raw.ok) {
      attempts.push({ maxAccounts: ma, hops: 0, identity: "unverified", error: raw.kind });
      lastErr = raw;
      if (raw.kind === "rate_limited" || raw.kind === "upstream_error") break;
      continue;
    }
    const leg = toLegQuote(raw.body, p, ma);
    if (!leg.ok) { lastErr = leg; attempts.push({ maxAccounts: ma, hops: 0, identity: "unverified", error: leg.kind }); continue; }
    attempts.push(...leg.quote.attempts);
    if (leg.quote.identity.status === "pool-exact") { best = leg.quote; break; }
    // never substitute: keep the DEX-restricted quote only as a labelled, rejected fallback
    if (!best || leg.quote.identity.expectedPoolShareBps > best.identity.expectedPoolShareBps) best = leg.quote;
  }
  if (!best) return { ok: false, kind: lastErr?.kind ?? "no_route", message: lastErr?.message ?? "No routes found" };
  return { ok: true, quote: { ...best, attempts } };
}

/** Short cache only to de-duplicate double clicks; quotes expire quickly and are never reused for decisions. */
class NotCacheable { constructor(public result: LegResult) {} }
export async function quoteLegCached(p: BuildParams & { poolAddress: string }): Promise<LegResult> {
  try {
    return await cached(`jup:${p.inputMint}:${p.outputMint}:${p.amount}:${p.poolAddress}:${p.taker}`, 8_000, async () => {
      const r = await quoteLeg(p);
      if (!r.ok) throw new NotCacheable(r); // failures (rate limit, upstream error) must never be served from cache
      return r;
    });
  } catch (e) {
    if (e instanceof NotCacheable) return e.result;
    throw e;
  }
}

/** Jobs waiting for or holding the serialized Jupiter slot. */
export const jupiterBacklog = () => queue.pending;
