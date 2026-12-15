export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

export interface RouteHop {
  ammKey: string;
  label: string;
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  percent: number;
  bps: number;
  /** present only on Dynamic Swap (JIT) steps */
  candidateSwaps?: unknown[];
}

export type PoolIdentity = "pool-exact" | "dex-restricted" | "unverified";

export interface IdentityResult {
  status: PoolIdentity;
  /** share of the hops that touch the expected pool, in bps of the first hop input */
  expectedPoolShareBps: number;
  hops: number;
  reasons: string[];
}

export interface LegQuote {
  inputMint: string;
  outputMint: string;
  inAmount: bigint;
  outAmount: bigint;
  /** worst-case output at the requested slippage */
  minOutAmount: bigint;
  priceImpactPct: string;
  route: RouteHop[];
  identity: IdentityResult;
  /** µlamports per compute unit suggested by Jupiter */
  computeUnitPrice: bigint | null;
  dexLabel: string;
  /** every /build attempt made to obtain this quote (transparency) */
  attempts: { maxAccounts: number | null; hops: number; identity: PoolIdentity; error?: string }[];
  quotedAt: number;
}

export type LegErrorKind =
  | "no_route"
  | "insufficient_liquidity"
  | "invalid_quote"
  | "rate_limited"
  | "upstream_error"
  | "skipped";

export type LegResult =
  | { ok: true; quote: LegQuote }
  | { ok: false; kind: LegErrorKind; message: string };

export type OpportunityState = "verified_positive" | "not_profitable" | "unverified";

export type UnverifiedReason =
  | "stale_pool"
  | "freshness_unknown"
  | "no_route"
  | "insufficient_liquidity"
  | "wrong_amm"
  | "invalid_quote"
  | "unsupported_quote_asset"
  | "unsupported_dex"
  | "rate_limited"
  | "upstream_error";

export interface NetworkCost {
  lamports: bigint;
  /** cost converted to USDC raw units (6 dp), rounded up */
  usdcRaw: bigint;
  solUsd: string;
  assumptions: string[];
}

export interface TwoLegEvaluation {
  state: OpportunityState;
  reasons: UnverifiedReason[];
  messages: string[];
  inputRaw: bigint;
  tokenRaw: bigint | null;
  sellOutRaw: bigint | null;
  /** sellOut - input. Pool fees are already inside both quotes. */
  quotedPnlRaw: bigint | null;
  networkCost: NetworkCost | null;
  /** quotedPnl - networkCost */
  netPnlRaw: bigint | null;
  quotedPnlBps: number | null;
  netPnlBps: number | null;
  /** worst case if both legs fill at their slippage floors */
  worstCasePnlRaw: bigint | null;
}
