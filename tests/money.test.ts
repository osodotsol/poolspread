import { describe, expect, it } from "vitest";
import { bpsOf, fromRaw, parseBigInt, priceToMicro, toRaw } from "@/lib/money";
import { estimateNetworkCost } from "@/lib/costs";

describe("money", () => {
  it("converts decimals exactly", () => {
    expect(toRaw("250", 6)).toBe(250_000_000n);
    expect(toRaw("0.739387", 8)).toBe(73_938_700n);
    expect(fromRaw(73_938_718n, 8)).toBe("0.73938718");
    expect(fromRaw(-355_273n, 6)).toBe("-0.355273");
    expect(fromRaw(250_000_000n, 6)).toBe("250");
  });
  it("handles raw amounts beyond 2^53 without precision loss", () => {
    const big = 9_007_199_254_740_993n; // 2^53 + 1
    expect(fromRaw(big, 3)).toBe("9007199254740.993");
    expect(toRaw(fromRaw(big, 3), 3)).toBe(big);
  });
  it("rejects bad input", () => {
    expect(() => toRaw("1e3", 6)).toThrow();
    expect(() => toRaw("-1", 6)).toThrow();
    expect(() => toRaw("1.1234567", 6)).toThrow();
    expect(parseBigInt("12.5")).toBeNull();
    expect(parseBigInt(12)).toBeNull();
    expect(parseBigInt("73938718")).toBe(73938718n);
  });
  it("computes bps", () => {
    expect(bpsOf(-355_273n, 250_000_000n)).toBe(-14.2);
    expect(bpsOf(1n, 0n)).toBe(0);
  });
  it("rounds SOL price to micro-USD half-up", () => {
    expect(priceToMicro("57.12")).toBe(57_120_000n);
    expect(priceToMicro("57.1234565")).toBe(57_123_457n);
  });
});

describe("network cost (separate from pool fees)", () => {
  it("2 legs: base fee + priority fee, rounded up, in USDC raw", () => {
    const c = estimateNetworkCost({ legs: 2, computeUnitPrices: [1666n, 1666n], solUsd: "57.12" });
    // per leg: 5000 + ceil(1666*400000/1e6)=667 -> 5667 ; x2 = 11334 lamports
    expect(c.lamports).toBe(11_334n);
    // 11334 * 57_120_000 / 1e9 = 647.4 -> ceil 648
    expect(c.usdcRaw).toBe(648n);
    expect(c.assumptions.length).toBeGreaterThan(0);
  });
  it("missing compute price falls back to base fee only", () => {
    const c = estimateNetworkCost({ legs: 2, computeUnitPrices: [null, null], solUsd: "100" });
    expect(c.lamports).toBe(10_000n);
  });
});
