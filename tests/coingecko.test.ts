import { describe, expect, it } from "vitest";
import { baseSideOnly, latestTradeTimestamp, normalizePools, TokenMultiSchema, PoolListSchema, isMint } from "@/lib/coingecko";
import { flagPools, groupPools } from "@/lib/discovery";
import pools from "./fixtures/cg_token_pools.json";
import trades from "./fixtures/cg_trades.json";
import multi from "./fixtures/cg_token_multi.json";
import { USDC_MINT } from "@/lib/types";

const GLDX = "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re";

describe("CoinGecko schemas (recorded live responses)", () => {
  it("parses the pool list and normalises mints, dex and numbers", () => {
    const all = normalizePools(pools.body, 123);
    expect(all.length).toBe(4);
    const p = baseSideOnly(all, GLDX);
    expect(p.length).toBeGreaterThan(0);
    expect(p.length).toBeLessThan(all.length); // recorded data includes pools where GLDx is the QUOTE asset
    for (const x of all) {
      expect(x.quoteMint).not.toMatch(/^solana_/);
      expect(typeof x.reserveUsd).toBe("number");
      expect(x.dexName.length).toBeGreaterThan(0);
      expect(x.fetchedAt).toBe(123);
    }
    for (const x of p) expect(x.baseMint).toBe(GLDX);
    expect(p.some((x) => x.quoteMint === USDC_MINT)).toBe(true);
  });
  it("rejects malformed payloads instead of fabricating defaults", () => {
    expect(() => PoolListSchema.parse({ data: [{ id: "x" }] })).toThrow();
    expect(() => normalizePools({})).toThrow();
    expect(() => TokenMultiSchema.parse({ data: [{ attributes: { address: "a" } }] })).toThrow();
  });
  it("extracts the latest trade timestamp", () => {
    const t = latestTradeTimestamp(trades.body)!;
    const max = Math.max(...trades.body.data.map((d) => Date.parse(d.attributes.block_timestamp)));
    expect(t).toBe(max);
    expect(latestTradeTimestamp({ data: [] })).toBeNull();
  });
  it("token metadata carries decimals", () => {
    const m = TokenMultiSchema.parse(multi.body);
    expect(m.data[0].attributes.decimals).toBe(8);
  });
  it("validates mint syntax before use in URLs", () => {
    expect(isMint(GLDX)).toBe(true);
    expect(isMint("../../key")).toBe(false);
    expect(isMint("abc")).toBe(false);
  });
});

describe("discovery grouping and flags", () => {
  const norm = baseSideOnly(normalizePools(pools.body), GLDX);
  it("groups by base mint and sorts by reserve", () => {
    const g = groupPools(norm);
    expect(g).toHaveLength(1);
    expect(g[0].mint).toBe(GLDX);
    const r = g[0].pools.map((p) => p.reserveUsd ?? 0);
    expect(r).toEqual([...r].sort((a, b) => b - a));
  });
  it("flags dex without a verified Jupiter label as not quotable, never guesses", () => {
    const f = flagPools(norm.map((p) => ({ ...p, dexId: "some-new-dex" })));
    expect(f.every((p) => p.flags.includes("not_quotable") && p.jupiterLabel === null)).toBe(true);
  });
  it("flags a mispriced pool as an outlier and excludes it from the displayed spread", () => {
    const usdc = norm.filter((p) => p.quoteMint === USDC_MINT);
    // perturbation test: a third pool cloned from a recorded one, with the price divided by 8 (the SNDK/ZeroFi failure mode)
    const bad = [...usdc, { ...usdc[0], address: "p2", basePriceUsd: usdc[0].basePriceUsd! / 8 }];
    const g = groupPools(bad)[0];
    expect(g.pools.find((p) => p.address === "p2")!.flags).toContain("price_outlier");
    expect(g.displayedSpreadBps === null || g.displayedSpreadBps < 500).toBe(true);
  });
  it("flags non-USDC quote and inactive pools", () => {
    const f = flagPools([{ ...norm[0], quoteMint: "So11111111111111111111111111111111111111112", volumeUsd: { m5: 0, h1: 0, h24: 0 }, txCount: { m5: 0, h1: 0, h24: 0 } }]);
    expect(f[0].flags).toEqual(expect.arrayContaining(["non_usdc_quote", "inactive"]));
  });
  it("de-duplicates pools by address", () => {
    expect(groupPools([...norm, ...norm])[0].pools).toHaveLength(norm.length);
  });
});
