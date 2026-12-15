import type { TokenGroup } from "@/lib/clientTypes";

/**
 * Display helpers for scan and pool data. Pure functions over backend data: nothing here invents a value.
 *
 * One methodology everywhere (scanner, landing preview, token workspace): the observed gap is computed over the
 * *comparable* pools only, i.e. pools the backend left unflagged (USDC-paired, quotable, active, not an outlier
 * beyond ±500 bps of the median, liquidity >= $20k), with the same formula as `groupPools` in src/lib/discovery.ts.
 * tests/gapConsistency.test.ts pins these functions to the backend's own result.
 */
type PoolLike = { flags: readonly string[]; basePriceUsd: number | null; reserveUsd: number | null };

export const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
/** Pools the backend did not flag, with a usable last-trade price. Same filter as discovery.groupPools. */
export const comparableOf = <P extends PoolLike>(pools: readonly P[]): P[] => pools.filter((p) => p.flags.length === 0 && p.basePriceUsd != null && p.basePriceUsd > 0);
export const comparablePools = (g: TokenGroup) => comparableOf(g.pools);
/** Lowest and highest comparable last-trade price: the two ends of the observed gap. */
export function priceRange(pools: readonly PoolLike[]): { lo: number; hi: number; n: number } | null {
  const prices = comparableOf(pools).map((p) => p.basePriceUsd!);
  return prices.length >= 2 ? { lo: Math.min(...prices), hi: Math.max(...prices), n: prices.length } : null;
}
/** Observed gap in bps, rounded to 0.1 bps exactly like the backend. Null with fewer than two comparable pools. */
export function observedGapBps(pools: readonly PoolLike[]): number | null {
  const r = priceRange(pools);
  return r ? Math.round((r.hi / r.lo - 1) * 1e5) / 10 : null;
}
/** Price shown for a token = median last-trade price of its comparable pools. */
export const medianPrice = (g: TokenGroup) => median(comparablePools(g).map((p) => p.basePriceUsd!));

/**
 * Price shown in the scanner. Normally the comparable-pool median. When a token has no comparable pool (none USDC-paired,
 * quotable and active), the median of ALL its listed pools' last-trade prices is used instead and flagged `approx`, so
 * the cell is informative without pretending to be a comparable price. Null only when no pool reports a price.
 */
export function scanPrice(g: TokenGroup): { value: number | null; approx: boolean } {
  const exact = medianPrice(g);
  if (exact != null) return { value: exact, approx: false };
  const any = median(g.pools.flatMap((p) => (p.basePriceUsd != null && p.basePriceUsd > 0 ? [p.basePriceUsd] : [])));
  return { value: any, approx: any != null };
}

/* ---------- formatting: one set of rules for every screen ---------- */
export const fmtPrice = (n: number | null | undefined) => (n == null ? "–" : n >= 1 ? "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "$" + n.toPrecision(4));
export const fmtGap = (b: number | null | undefined) => (b == null ? "–" : `${b >= 100 ? b.toFixed(0) : b.toFixed(1)} bps`);
/** Compact USD for dense tables: $5.52M, $482K, $940. */
export const fmtUsdCompact = (n: number | null | undefined) => {
  if (n == null) return "–";
  const a = Math.abs(n);
  return a >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : a >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`;
};
export const symbolOf = (g: TokenGroup, symbols: Record<string, string> | undefined) => symbols?.[g.mint] ?? g.rwa?.symbol ?? `${g.mint.slice(0, 4)}…`;
