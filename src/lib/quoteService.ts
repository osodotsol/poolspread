import { estimateNetworkCost } from "./costs";
import { poolFreshness, solUsd } from "./coingecko";
import { classifyFreshness, STALE_TRADE_MS, type FlaggedPool, type FreshnessState } from "./discovery";
import { quoteLegCached, type BuildParams } from "./jupiter";
import { evaluateTwoLeg } from "./twoLeg";
import { USDC_MINT, type LegResult, type TwoLegEvaluation, type UnverifiedReason } from "./types";

export const MIN_SIZE_USDC = 10_000_000n;        // $10
export const MAX_SIZE_USDC = 100_000_000_000n;   // $100,000 (beyond this Jupiter just says insufficient liquidity)

export interface TwoLegResponse {
  mint: string;
  buyPool: string; sellPool: string;
  evaluation: TwoLegEvaluation;
  buy: LegResult | null; sell: LegResult | null;
  freshness: {
    buyLastTradeMs: number | null; sellLastTradeMs: number | null; staleAfterMs: number;
    /** fresh / stale = evaluated; unknown = the trades request failed (lastTradeMs is then null and means "not known") */
    buyStatus: FreshnessState; sellStatus: FreshnessState;
    buyReason: string | null; sellReason: string | null;
  };
  quotedAt: number;
  /** quotes are snapshots; separate-leg execution can fill differently */
  quoteTtlMs: number;
}

export const QUOTE_TTL_MS = 30_000;

function precheck(p: FlaggedPool, side: "buy" | "sell"): UnverifiedReason[] {
  const r: UnverifiedReason[] = [];
  if (p.quoteMint !== USDC_MINT) r.push("unsupported_quote_asset");
  if (!p.jupiterLabel) r.push("unsupported_dex");
  void side;
  return r;
}

export async function quoteTwoLeg(args: {
  mint: string; buyPool: FlaggedPool; sellPool: FlaggedPool; sizeRaw: bigint; taker: string;
  quoteLeg?: typeof quoteLegCached; now?: () => number;
}): Promise<TwoLegResponse> {
  const quoteLeg = args.quoteLeg ?? quoteLegCached;
  const now = args.now ?? Date.now;
  const { buyPool, sellPool, mint, sizeRaw, taker } = args;
  const pre = [...precheck(buyPool, "buy"), ...precheck(sellPool, "sell")];
  const [bf, sf, sol] = await Promise.all([
    poolFreshness(buyPool.address),
    buyPool.address === sellPool.address ? Promise.resolve(null) : poolFreshness(sellPool.address),
    solUsd().catch(() => null),
  ]);
  const bv = classifyFreshness(bf, now());
  const sv = sf ? classifyFreshness(sf, now()) : bv;

  const base = {
    mint, buyPool: buyPool.address, sellPool: sellPool.address, quotedAt: now(), quoteTtlMs: QUOTE_TTL_MS,
    freshness: { buyLastTradeMs: bv.lastTradeMs, sellLastTradeMs: sv.lastTradeMs, staleAfterMs: STALE_TRADE_MS,
      buyStatus: bv.state, sellStatus: sv.state, buyReason: bv.reason, sellReason: sv.reason },
  };
  if (pre.length) {
    return { ...base, buy: null, sell: null, evaluation: {
      state: "unverified", reasons: [...new Set(pre)], messages: ["pool cannot be quoted through Jupiter /build (non-USDC quote asset or unsupported DEX)"],
      inputRaw: sizeRaw, tokenRaw: null, sellOutRaw: null, quotedPnlRaw: null, networkCost: null, netPnlRaw: null,
      quotedPnlBps: null, netPnlBps: null, worstCasePnlRaw: null } };
  }
  const common = { taker } as Pick<BuildParams, "taker">;
  const buy = await quoteLeg({ ...common, inputMint: USDC_MINT, outputMint: mint, amount: sizeRaw, dexLabel: buyPool.jupiterLabel!, poolAddress: buyPool.address });
  // leg 2 consumes the EXACT raw output of leg 1 (bigint, no rounding)
  const sell: LegResult = buy.ok
    ? await quoteLeg({ ...common, inputMint: mint, outputMint: USDC_MINT, amount: buy.quote.outAmount, dexLabel: sellPool.jupiterLabel!, poolAddress: sellPool.address })
    : { ok: false, kind: "skipped", message: "not requested because the buy leg failed" };

  const cus = [buy.ok ? buy.quote.computeUnitPrice : null, sell.ok ? sell.quote.computeUnitPrice : null];
  let networkCost = null;
  try { networkCost = sol ? estimateNetworkCost({ legs: 2, computeUnitPrices: cus, solUsd: sol }) : null; } catch { /* invalid price => unverified */ }
  // The expiry clock is anchored to the OLDEST leg quote (a cached leg must not refresh it).
  const legTimes = [buy, sell].flatMap((l) => (l.ok ? [l.quote.quotedAt] : []));
  if (legTimes.length) base.quotedAt = Math.min(...legTimes);
  const evaluation = evaluateTwoLeg({ inputRaw: sizeRaw, buy, sell, networkCost, buyPoolStale: bv.state === "stale", sellPoolStale: sv.state === "stale",
    buyFreshnessUnknown: bv.state === "unknown", sellFreshnessUnknown: sv.state === "unknown" });
  return { ...base, buy, sell, evaluation };
}
