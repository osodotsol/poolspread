import { beforeAll, describe, expect, it } from "vitest";
import { LIVE, loadLocalEnv } from "./liveEnv";
import { scan } from "@/lib/discovery";
import { solUsd } from "@/lib/coingecko";

// Live network checks. Run with: LIVE=1 npm test
describe.skipIf(!LIVE)("live CoinGecko", () => {
  beforeAll(loadLocalEnv);
  it("RWA scan returns real multi-pool groups with schema-valid pools", async () => {
    const r = await scan("rwa", 10);
    expect(r.scannedTokens).toBe(10);
    expect(r.groups.length).toBeGreaterThan(0);
    for (const g of r.groups) {
      expect(g.pools.length).toBeGreaterThanOrEqual(2);
      for (const p of g.pools) expect(p.baseMint).toBe(g.mint);
      expect(g.rwa).not.toBeNull();
    }
    console.log("rwa groups:", r.groups.map((g) => `${r.symbols[g.mint] ?? g.mint.slice(0, 4)}:${g.pools.length}p/${g.comparablePools}c/${g.displayedSpreadBps}bps`).join(" "));
  });
  it("top-volume scan works and SOL price is numeric", async () => {
    const r = await scan("top", 10);
    expect(r.scannedTokens).toBeGreaterThan(0);
    expect(Number(await solUsd())).toBeGreaterThan(0);
    console.log("top groups:", r.groups.length);
  });
});

import { tokenPools } from "@/lib/coingecko";
import { flagPools } from "@/lib/discovery";
import { quoteTwoLeg } from "@/lib/quoteService";
import fs from "node:fs";

describe.skipIf(!LIVE)("live two-leg quote (Jupiter /build keyless, serialized)", () => {
  beforeAll(loadLocalEnv);
  it("GLDx Orca<->Raydium CLMM: chains exact raw output and classifies strictly", async () => {
    const GLDX = "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re";
    const pools = flagPools(await tokenPools(GLDX));
    const orca = pools.find((p) => p.dexId === "orca" && p.quoteMint.startsWith("EPjF"))!;
    const ray = pools.find((p) => p.dexId === "raydium-clmm" && p.quoteMint.startsWith("EPjF"))!;
    expect(orca && ray).toBeTruthy();
    const r = await quoteTwoLeg({ mint: GLDX, buyPool: orca, sellPool: ray, sizeRaw: 250_000_000n, taker: "GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ" });
    const ev = r.evaluation;
    fs.writeFileSync("tests/.live-last.json", JSON.stringify(r, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 1));
    expect(["verified_positive", "not_profitable", "unverified"]).toContain(ev.state);
    if (r.buy?.ok && r.sell?.ok) {
      expect(r.sell.quote.inAmount).toBe(r.buy.quote.outAmount); // exact raw chain
      for (const q of [r.buy.quote, r.sell.quote])
        if (q.identity.status === "pool-exact") { expect(q.route).toHaveLength(1); expect(q.route[0].percent).toBe(100); }
    }
    console.log("state", ev.state, "quotedPnlRaw", String(ev.quotedPnlRaw), "net", String(ev.netPnlRaw), "reasons", ev.reasons.join());
  });
});

import { inspectMint } from "@/lib/solana";
describe.skipIf(!LIVE)("live Solana RPC", () => {
  beforeAll(loadLocalEnv);
  it("inspects a Token-2022 xStock mint on the configured RPC", async () => {
    const r = await inspectMint("Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re");
    expect(r.program).toBe("token-2022");
    console.log("holders:", r.holders ? `top10=${r.holders.top10Bps}bps` : r.holdersUnavailable);
  });
});
