import { jupiterLabel } from "./dexes";
import { classifyUpstream, UpstreamError, rwaTokensDetailed, tokenIdentities, tokenPoolsDetailed, type CoinListStatus, topPoolsDetailed, type PoolFreshness, type PoolInfo, type RwaToken, type UpstreamCode } from "./coingecko";
import { mapLimit } from "./queue";
import { USDC_MINT } from "./types";

export type PoolFlag = "inactive" | "low_liquidity" | "price_outlier" | "not_quotable" | "non_usdc_quote";
export const MIN_RESERVE_USD = 20_000;
export const OUTLIER_BPS = 500;
/** a pool whose last trade is older than this is treated as stale for opportunity states */
export const STALE_TRADE_MS = 30 * 60_000;

export type FreshnessState = "fresh" | "stale" | "unknown";
export interface FreshnessView {
  state: FreshnessState;
  /** newest trade time; null when there is none or freshness is unknown */
  lastTradeMs: number | null;
  /** why: "no_trades_in_window" (evaluated, none found) or the upstream failure code (not evaluated) */
  reason: string | null;
}
/** stale only when freshness was actually evaluated; any failure is "unknown", never an assertion about the market. */
export function classifyFreshness(f: PoolFreshness | null, now: number): FreshnessView {
  if (!f) return { state: "unknown", lastTradeMs: null, reason: "not_checked" };
  if (f.status === "unknown") return { state: "unknown", lastTradeMs: null, reason: f.reason };
  if (f.lastTradeMs === null) return { state: "stale", lastTradeMs: null, reason: "no_trades_in_window" };
  return { state: now - f.lastTradeMs > STALE_TRADE_MS ? "stale" : "fresh", lastTradeMs: f.lastTradeMs, reason: null };
}

export interface FlaggedPool extends PoolInfo { flags: PoolFlag[]; jupiterLabel: string | null }

export interface TokenGroup {
  mint: string;
  pools: FlaggedPool[];
  /** USDC-quoted, quotable pools that are active and not outliers */
  comparablePools: number;
  /** last-trade price gap across comparable pools. DISPLAY ONLY: not an executable spread. */
  displayedSpreadBps: number | null;
  totalReserveUsd: number;
  totalVolume24hUsd: number;
  rwa: RwaToken | null;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function flagPools(pools: PoolInfo[]): FlaggedPool[] {
  const usdcPrices = pools.filter((p) => p.quoteMint === USDC_MINT && p.basePriceUsd && p.basePriceUsd > 0).map((p) => p.basePriceUsd!);
  const med = usdcPrices.length >= 2 ? median(usdcPrices) : null;
  return pools.map((p) => {
    const flags: PoolFlag[] = [];
    if (!(p.volumeUsd.h24 && p.volumeUsd.h24 > 0) && p.txCount.h24 === 0) flags.push("inactive");
    if ((p.reserveUsd ?? 0) < MIN_RESERVE_USD) flags.push("low_liquidity");
    if (p.quoteMint !== USDC_MINT) flags.push("non_usdc_quote");
    if (!jupiterLabel(p.dexId)) flags.push("not_quotable");
    if (med && p.basePriceUsd && Math.abs(p.basePriceUsd / med - 1) * 1e4 > OUTLIER_BPS) flags.push("price_outlier");
    return { ...p, flags, jupiterLabel: jupiterLabel(p.dexId) };
  });
}

export function groupPools(all: PoolInfo[], rwaByMint: Map<string, RwaToken> = new Map()): TokenGroup[] {
  const byMint = new Map<string, PoolInfo[]>();
  const seen = new Set<string>();
  for (const p of all) {
    if (seen.has(p.address)) continue;
    seen.add(p.address);
    byMint.set(p.baseMint, [...(byMint.get(p.baseMint) ?? []), p]);
  }
  return [...byMint.entries()].map(([mint, ps]) => {
    const pools = flagPools(ps).sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0));
    const comparable = pools.filter((p) => p.flags.length === 0 && p.basePriceUsd);
    const prices = comparable.map((p) => p.basePriceUsd!);
    const spread = comparable.length >= 2 ? Math.round((Math.max(...prices) / Math.min(...prices) - 1) * 1e5) / 10 : null;
    return {
      mint, pools, comparablePools: comparable.length, displayedSpreadBps: spread,
      totalReserveUsd: pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0),
      totalVolume24hUsd: pools.reduce((s, p) => s + (p.volumeUsd.h24 ?? 0), 0),
      rwa: rwaByMint.get(mint) ?? null,
    };
  });
}

export type ScanMode = "top" | "rwa";

export type ScanStatus = "complete" | "partial" | "failed";
export type ScanIssueCode = UpstreamCode | "incomplete_pool_data";
export interface ScanIssue { stage: "discovery" | "rwa_list" | "pools" | "metadata"; code: ScanIssueCode; mint?: string; count?: number }
export interface ScanResult {
  groups: TokenGroup[]; symbols: Record<string, string>;
  /** token logo URLs from the same CoinGecko token metadata (keyed by mint), only where CoinGecko provides one */
  images: Record<string, string>;
  /** tokens selected for the scan (unchanged meaning) */
  scannedTokens: number;
  /** tokens whose pool lookup succeeded / failed (succeeded + failed = scannedTokens) */
  succeededTokens: number; failedTokens: number;
  /** complete: nothing failed. partial: results are real but incomplete, see issues. failed: no usable result. */
  status: ScanStatus;
  issues: ScanIssue[];
  /** rwa mode only: freshness of the CoinGecko coin list used to find tokenized assets (fresh / cached / stale + reason) */
  metadata?: { coinList: CoinListStatus };
}
const failedScan = (issues: ScanIssue[]): ScanResult => ({ groups: [], symbols: {}, images: {}, scannedTokens: 0, succeededTokens: 0, failedTokens: 0, status: "failed", issues });

/**
 * Hard budget for one whole scan. Every stage is raced against what is left of it: work that has not started when it
 * runs out is skipped and reported as a `timeout` issue, never as an empty success. Must stay below the host's request
 * limit and the browsers' client timeouts (LiveScan 270 s, app scanner 270 s).
 */
export const SCAN_DEADLINE_MS = 240_000;

/** Rejects with a 504 UpstreamError (classified "timeout") if `p` has not settled within `ms`. The underlying work keeps going and still fills the caches. */
function raceDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  if (ms <= 0) { p.catch(() => undefined); return Promise.reject(new UpstreamError(504, "scan deadline")); }
  let timer: ReturnType<typeof setTimeout>;
  const dl = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new UpstreamError(504, "scan deadline")), ms); });
  p.catch(() => undefined);
  return Promise.race([p, dl]).finally(() => clearTimeout(timer));
}

/** Live scan: fan out per-token pool lookups (cached, bounded concurrency). Never hides a failed request: see ScanResult.issues. */
export async function scan(mode: ScanMode, limit = 16, opts: { deadlineMs?: number; now?: () => number } = {}): Promise<ScanResult> {
  const now = opts.now ?? Date.now;
  const end = now() + (opts.deadlineMs ?? SCAN_DEADLINE_MS);
  const left = () => end - now();
  const issues: ScanIssue[] = [];
  let mints: string[];
  const rwaByMint = new Map<string, RwaToken>();
  let metadata: ScanResult["metadata"];
  try {
    if (mode === "rwa") {
      const rwa = await raceDeadline(rwaTokensDetailed(), left());
      metadata = { coinList: rwa.coinList };
      for (const code of rwa.failures) issues.push({ stage: "rwa_list", code });
      rwa.tokens.forEach((r) => rwaByMint.set(r.mint, r));
      mints = [...rwa.tokens].sort((a, b) => (b.volume24h ?? 0) - (a.volume24h ?? 0)).slice(0, limit).map((r) => r.mint);
    } else {
      const vol = new Map<string, number>();
      const pages = await Promise.allSettled([1, 2].map((p) => raceDeadline(topPoolsDetailed(p), left())));
      const firstErr = pages.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (firstErr && pages.every((r) => r.status === "rejected")) throw firstErr.reason;
      for (const r of pages) {
        if (r.status === "rejected") { issues.push({ stage: "discovery", code: classifyUpstream(r.reason) }); continue; }
        if (r.value.dropped) issues.push({ stage: "discovery", code: "incomplete_pool_data", count: r.value.dropped });
        for (const p of r.value.pools) vol.set(p.baseMint, (vol.get(p.baseMint) ?? 0) + (p.volumeUsd.h24 ?? 0));
      }
      mints = [...vol.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([m]) => m);
    }
  } catch (e) {
    return failedScan([...issues, { stage: mode === "rwa" ? "rwa_list" : "discovery", code: classifyUpstream(e) }]);
  }

  const lists = await mapLimit(mints, 4, async (m) => {
    // out of budget: do not even start this token's lookup (reported as a timeout, never as "no pools")
    if (left() <= 0) return { mint: m, ok: false as const, code: "timeout" as UpstreamCode };
    try { return { mint: m, ok: true as const, ...(await raceDeadline(tokenPoolsDetailed(m), left())) }; }
    catch (e) { return { mint: m, ok: false as const, code: classifyUpstream(e) }; }
  });
  const okLists = lists.flatMap((l) => (l.ok ? [l] : []));
  for (const l of lists) {
    if (!l.ok) issues.push({ stage: "pools", code: l.code, mint: l.mint });
    else if (l.dropped) issues.push({ stage: "pools", code: "incomplete_pool_data", mint: l.mint, count: l.dropped });
  }
  const failedTokens = lists.length - okLists.length;
  const counts = { scannedTokens: mints.length, succeededTokens: okLists.length, failedTokens };
  if (mints.length > 0 && okLists.length === 0) return { ...failedScan(issues), ...counts, ...(metadata ? { metadata } : {}) };

  const groups = groupPools(okLists.flatMap((l) => l.pools), rwaByMint)
    .filter((g) => g.pools.length >= 2)
    .sort((a, b) => b.comparablePools - a.comparablePools || b.totalVolume24hUsd - a.totalVolume24hUsd);
  const symbols: Record<string, string> = {};
  const images: Record<string, string> = {};
  if (groups.length) {
    try { (await raceDeadline(tokenIdentities(groups.map((g) => g.mint)), left())).items.forEach((m) => { symbols[m.address] = m.symbol; if (m.imageUrl) images[m.address] = m.imageUrl; }); }
    catch (e) { issues.push({ stage: "metadata", code: classifyUpstream(e) }); }
  }
  rwaByMint.forEach((r, m) => (symbols[m] ??= r.symbol));
  return { groups, symbols, images, ...counts, status: issues.length ? "partial" : "complete", issues, ...(metadata ? { metadata } : {}) };
}
