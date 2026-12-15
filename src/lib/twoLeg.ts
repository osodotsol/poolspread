import { bpsOf } from "./money";
import type {
  LegResult, NetworkCost, TwoLegEvaluation, UnverifiedReason,
} from "./types";

export interface EvaluateArgs {
  inputRaw: bigint;
  buy: LegResult;
  sell: LegResult;
  /** null when SOL price is unavailable: the result is then unverified */
  networkCost: NetworkCost | null;
  /** pool freshness already judged by the caller (CoinGecko last trade age) */
  buyPoolStale?: boolean;
  sellPoolStale?: boolean;
  /** true when the trades request failed: freshness is unknown, which is not the same as stale */
  buyFreshnessUnknown?: boolean;
  sellFreshnessUnknown?: boolean;
}

function unverified(
  inputRaw: bigint, reasons: UnverifiedReason[], messages: string[],
  partial: Partial<TwoLegEvaluation> = {},
): TwoLegEvaluation {
  return {
    state: "unverified", reasons, messages, inputRaw,
    tokenRaw: null, sellOutRaw: null, quotedPnlRaw: null, networkCost: null,
    netPnlRaw: null, quotedPnlBps: null, netPnlBps: null, worstCasePnlRaw: null,
    ...partial,
  };
}

const KIND_TO_REASON = {
  no_route: "no_route",
  insufficient_liquidity: "insufficient_liquidity",
  invalid_quote: "invalid_quote",
  rate_limited: "rate_limited",
  upstream_error: "upstream_error",
  skipped: null,
} as const;

/**
 * Pure classification of a two-leg quote.
 *   quotedPnl = sellOut - input          (pool fees are already inside both outputs)
 *   netPnl    = quotedPnl - networkCost  (network cost estimated separately, once)
 * Anything that is not a valid, pool-exact, chained, fresh pair is "unverified".
 */
export function evaluateTwoLeg(a: EvaluateArgs): TwoLegEvaluation {
  const reasons: UnverifiedReason[] = [];
  const messages: string[] = [];
  for (const [name, leg] of [["buy", a.buy], ["sell", a.sell]] as const) {
    if (!leg.ok) {
      const reason = KIND_TO_REASON[leg.kind];
      if (reason) reasons.push(reason);
      messages.push(`${name} leg: ${leg.message}`);
    }
  }
  if (a.buyPoolStale || a.sellPoolStale) {
    reasons.push("stale_pool");
    messages.push(`${a.buyPoolStale ? "buy" : "sell"} pool has no recent trade`);
  }
  if (a.buyFreshnessUnknown || a.sellFreshnessUnknown) {
    reasons.push("freshness_unknown");
    messages.push(`${a.buyFreshnessUnknown ? "buy" : "sell"} pool freshness could not be checked (market-data request failed)`);
  }
  if (!a.buy.ok || !a.sell.ok) return unverified(a.inputRaw, uniq(reasons), messages);

  const buy = a.buy.quote, sell = a.sell.quote;
  const chain: string[] = [];
  if (buy.inAmount !== a.inputRaw) chain.push("buy input differs from requested size");
  if (buy.outAmount <= 0n || sell.outAmount <= 0n) chain.push("zero output amount");
  if (sell.inAmount !== buy.outAmount) chain.push("sell input is not the exact raw output of the buy");
  if (buy.outputMint !== sell.inputMint) chain.push("leg mints do not chain");
  if (chain.length) {
    reasons.push("invalid_quote");
    messages.push(...chain);
  }
  for (const [name, q] of [["buy", buy], ["sell", sell]] as const) {
    if (q.identity.status !== "pool-exact") {
      reasons.push("wrong_amm");
      messages.push(`${name} leg is ${q.identity.status}: ${q.identity.reasons.join("; ")}`);
    }
  }
  if (!a.networkCost) {
    reasons.push("upstream_error");
    messages.push("network cost unavailable (SOL price missing)");
  }
  const partial = {
    tokenRaw: buy.outAmount, sellOutRaw: sell.outAmount,
    quotedPnlRaw: sell.outAmount - a.inputRaw,
    quotedPnlBps: bpsOf(sell.outAmount - a.inputRaw, a.inputRaw),
  };
  if (reasons.length) return unverified(a.inputRaw, uniq(reasons), messages, partial);

  const cost = a.networkCost!;
  const quotedPnl = sell.outAmount - a.inputRaw;
  const net = quotedPnl - cost.usdcRaw;
  return {
    state: net > 0n ? "verified_positive" : "not_profitable",
    reasons: [], messages: [], inputRaw: a.inputRaw,
    tokenRaw: buy.outAmount, sellOutRaw: sell.outAmount,
    quotedPnlRaw: quotedPnl, networkCost: cost, netPnlRaw: net,
    quotedPnlBps: bpsOf(quotedPnl, a.inputRaw), netPnlBps: bpsOf(net, a.inputRaw),
    // worst case: sell leg at its slippage floor given the buy fills at quote.
    // (the buy-leg floor is not chained here because leg 2 size is fixed to the quoted output)
    worstCasePnlRaw: sell.minOutAmount - a.inputRaw - cost.usdcRaw,
  };
}

const uniq = <T,>(xs: T[]) => [...new Set(xs)];
