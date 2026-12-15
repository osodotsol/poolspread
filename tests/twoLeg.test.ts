import { describe, expect, it } from "vitest";
import { evaluateTwoLeg } from "@/lib/twoLeg";
import { estimateNetworkCost } from "@/lib/costs";
import { gldx, legFrom, multiHop } from "./helpers";
import { USDC_MINT, type LegResult } from "@/lib/types";

const cost = estimateNetworkCost({ legs: 2, computeUnitPrices: [1666n, 1666n], solUsd: "57.12" });
const buy = legFrom(gldx.buy as never, gldx.orcaPool, USDC_MINT, gldx.mint, "Whirlpool");
const sell = legFrom(gldx.sell as never, gldx.rayPool, gldx.mint, USDC_MINT, "Raydium CLMM");
const ok = (quote: typeof buy): LegResult => ({ ok: true, quote });
const INPUT = 250_000_000n;

describe("two-leg evaluation (recorded GLDx $250 Orca->Raydium)", () => {
  it("chains exact raw output and reports negative result as not_profitable", () => {
    expect(sell.inAmount).toBe(buy.outAmount);
    const e = evaluateTwoLeg({ inputRaw: INPUT, buy: ok(buy), sell: ok(sell), networkCost: cost });
    expect(e.state).toBe("not_profitable");
    expect(e.quotedPnlRaw).toBe(249_644_727n - INPUT); // -355273
    expect(e.netPnlRaw).toBe(-355_273n - cost.usdcRaw);
    expect(e.worstCasePnlRaw! < e.netPnlRaw!).toBe(true);
  });
  it("does not deduct pool fees a second time: only network cost is subtracted", () => {
    const e = evaluateTwoLeg({ inputRaw: INPUT, buy: ok(buy), sell: ok(sell), networkCost: cost });
    expect(e.quotedPnlRaw! - e.netPnlRaw!).toBe(cost.usdcRaw);
  });
  it("verified_positive only when net (after network cost) is > 0", () => {
    const rich = { ...sell, outAmount: INPUT + 10_000n };
    const e = evaluateTwoLeg({ inputRaw: INPUT, buy: ok(buy), sell: ok(rich), networkCost: cost });
    expect(e.state).toBe("verified_positive");
    expect(e.netPnlRaw).toBe(10_000n - cost.usdcRaw);
    // gross positive but swallowed by costs => not_profitable
    const thin = { ...sell, outAmount: INPUT + 100n };
    expect(evaluateTwoLeg({ inputRaw: INPUT, buy: ok(buy), sell: ok(thin), networkCost: cost }).state).toBe("not_profitable");
  });
  it("breaking the exact-amount chain is unverified/invalid_quote", () => {
    const bad = { ...sell, inAmount: sell.inAmount + 1n };
    const e = evaluateTwoLeg({ inputRaw: INPUT, buy: ok(buy), sell: ok(bad), networkCost: cost });
    expect(e.state).toBe("unverified");
    expect(e.reasons).toContain("invalid_quote");
  });
  it("non pool-exact legs are rejected (wrong_amm), never silently accepted", () => {
    const restricted = legFrom(gldx.buy as never, multiHop.pool, USDC_MINT, gldx.mint, "Whirlpool");
    const e = evaluateTwoLeg({ inputRaw: INPUT, buy: ok(restricted), sell: ok(sell), networkCost: cost });
    expect(e.state).toBe("unverified");
    expect(e.reasons).toContain("wrong_amm");
    expect(e.netPnlRaw).toBeNull();
  });
  it("missing route / insufficient liquidity / stale pool are unverified", () => {
    const nr: LegResult = { ok: false, kind: "no_route", message: "No routes found" };
    const il: LegResult = { ok: false, kind: "insufficient_liquidity", message: "Insufficient liquidity" };
    expect(evaluateTwoLeg({ inputRaw: INPUT, buy: ok(buy), sell: nr, networkCost: cost }).reasons).toEqual(["no_route"]);
    expect(evaluateTwoLeg({ inputRaw: INPUT, buy: il, sell: nr, networkCost: cost }).reasons).toEqual(["insufficient_liquidity", "no_route"]);
    const st = evaluateTwoLeg({ inputRaw: INPUT, buy: ok(buy), sell: ok(sell), networkCost: cost, sellPoolStale: true });
    expect(st.state).toBe("unverified");
    expect(st.reasons).toContain("stale_pool");
  });
  it("wrong buy size is invalid", () => {
    expect(evaluateTwoLeg({ inputRaw: INPUT + 1n, buy: ok(buy), sell: ok(sell), networkCost: cost }).reasons).toContain("invalid_quote");
  });
  it("missing network cost cannot be verified", () => {
    expect(evaluateTwoLeg({ inputRaw: INPUT, buy: ok(buy), sell: ok(sell), networkCost: null }).state).toBe("unverified");
  });
});
