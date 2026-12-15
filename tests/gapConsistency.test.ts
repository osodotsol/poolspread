import { describe, expect, it } from "vitest";
import { flagPools, groupPools, OUTLIER_BPS } from "@/lib/discovery";
import type { PoolInfo } from "@/lib/coingecko";
import { USDC_MINT } from "@/lib/types";
import { comparableOf, observedGapBps, priceRange } from "@/components/scanMath";
import ant from "./fixtures/ant_pools_live.json";

/**
 * Regression for the ANT discrepancy (scanner gap vs workspace / landing strip). The scanner gap comes from the
 * backend's groupPools; the workspace and landing views compute it on the client. They must agree on the same pools.
 */
const antPools = ant.pools as unknown as PoolInfo[];

describe("observed gap: one methodology on every screen", () => {
  it("live ANT pools: client gap equals the backend scanner gap, on both data paths", () => {
    const g = groupPools(antPools)[0];                  // scanner path (scan -> groupPools)
    const tokenView = flagPools(antPools);              // workspace path (/api/token -> flagPools)
    expect(g.mint).toBe(ant.mint);
    expect(g.displayedSpreadBps).toBe(78.4);            // backend value for the recorded snapshot (2026-12-15)
    expect(observedGapBps(g.pools)).toBe(g.displayedSpreadBps);
    expect(observedGapBps(tokenView)).toBe(g.displayedSpreadBps);
    expect(comparableOf(tokenView)).toHaveLength(g.comparablePools);
  });

  it("the strip's price range uses every comparable pool, so its ends reproduce the gap exactly", () => {
    const g = groupPools(antPools)[0];
    const r = priceRange(g.pools)!;
    expect(r.n).toBe(g.comparablePools);
    expect(Math.round((r.hi / r.lo - 1) * 1e5) / 10).toBe(g.displayedSpreadBps);
  });

  it("more than 8 comparable pools: a small in-window pool still sets the gap (the old strip dropped it)", () => {
    const base = antPools.find((p) => p.quoteMint === USDC_MINT && p.dexId === "raydium-clmm")!;
    const mk = (i: number, price: number, reserve: number): PoolInfo => ({ ...base, address: `Pool${i}`.padEnd(44, "1"), basePriceUsd: price, reserveUsd: reserve });
    // ten liquid pools within 10 bps, plus one $25k pool 450 bps below the median: still comparable (< 500 bps)
    const pools = [...Array.from({ length: 10 }, (_, i) => mk(i, 100 + i * 0.01, 1_000_000 - i * 1000)), mk(99, 95.5, 25_000)];
    const g = groupPools(pools)[0];
    expect(g.comparablePools).toBe(11);
    expect(g.displayedSpreadBps).toBeGreaterThan(450);
    expect(observedGapBps(g.pools)).toBe(g.displayedSpreadBps);
    // what the previous landing strip did: only the 8 most liquid pools, a different (much smaller) range
    const top8 = [...comparableOf(g.pools)].sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0)).slice(0, 8);
    expect(observedGapBps(top8)).toBeLessThan(10);
  });

  it("an outlier beyond the 500 bps window is excluded from both the backend and client gap", () => {
    const base = antPools.find((p) => p.quoteMint === USDC_MINT && p.dexId === "raydium-clmm")!;
    const mk = (i: number, price: number): PoolInfo => ({ ...base, address: `Out${i}`.padEnd(44, "1"), basePriceUsd: price, reserveUsd: 500_000 });
    const pools = [mk(1, 100), mk(2, 100.2), mk(3, 100.4), mk(4, 100 * (1 + (OUTLIER_BPS + 100) / 1e4))];
    const g = groupPools(pools)[0];
    expect(g.pools.find((p) => p.address.startsWith("Out4"))!.flags).toContain("price_outlier");
    expect(g.displayedSpreadBps).toBe(40);
    expect(observedGapBps(flagPools(pools))).toBe(40);
  });
});
