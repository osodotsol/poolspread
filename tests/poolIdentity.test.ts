import { describe, expect, it } from "vitest";
import { classifyRoute } from "@/lib/poolIdentity";
import { gldx, hop, multiHop } from "./helpers";
import { USDC_MINT } from "@/lib/types";

describe("strict pool identity (recorded live routes)", () => {
  const buyHops = gldx.buy.route.map((h) => hop(h as never));
  it("single 100% hop with exact ammKey is pool-exact", () => {
    const r = classifyRoute(buyHops, { poolAddress: gldx.orcaPool, inputMint: USDC_MINT, outputMint: gldx.mint });
    expect(r.status).toBe("pool-exact");
    expect(r.reasons).toEqual([]);
  });
  it("same route but a different CoinGecko pool is NOT exact", () => {
    const r = classifyRoute(buyHops, { poolAddress: gldx.rayPool, inputMint: USDC_MINT, outputMint: gldx.mint });
    expect(r.status).toBe("dex-restricted");
    expect(r.reasons.join()).toContain("not the expected pool");
  });
  it("multi-hop route that includes the pool is DEX-restricted with its share reported", () => {
    const r = classifyRoute(multiHop.route, { poolAddress: multiHop.pool, inputMint: multiHop.usdc, outputMint: multiHop.nvdax });
    expect(r.status).toBe("dex-restricted");
    expect(r.hops).toBe(4);
    expect(r.expectedPoolShareBps).toBe(6535);
  });
  it("direction mismatch is rejected", () => {
    const r = classifyRoute(buyHops, { poolAddress: gldx.orcaPool, inputMint: gldx.mint, outputMint: USDC_MINT });
    expect(r.status).not.toBe("pool-exact");
  });
  it("a split single hop (<100%) is not exact", () => {
    const h = { ...buyHops[0], percent: 78.79, bps: 7879 };
    expect(classifyRoute([h], { poolAddress: gldx.orcaPool, inputMint: USDC_MINT, outputMint: gldx.mint }).status).toBe("dex-restricted");
  });
  it("Dynamic Swap steps are never exact", () => {
    const h = { ...buyHops[0], candidateSwaps: [{ ammKey: gldx.orcaPool }] };
    expect(classifyRoute([h], { poolAddress: gldx.orcaPool, inputMint: USDC_MINT, outputMint: gldx.mint }).status).toBe("dex-restricted");
  });
  it("empty route is unverified", () => {
    expect(classifyRoute([], { poolAddress: "x", inputMint: "a", outputMint: "b" }).status).toBe("unverified");
  });
});
