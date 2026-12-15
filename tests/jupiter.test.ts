import { afterEach, describe, expect, it, vi } from "vitest";
import routes from "./fixtures/routes.json";
import rec from "./fixtures/jup_build.json";
import { BuildSchema, mapError, quoteLeg, rawBuild, toLegQuote, _queueForTests } from "@/lib/jupiter";
import { RateLimitedQueue } from "@/lib/queue";
import { USDC_MINT } from "@/lib/types";

const GLDX = "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re";
const ORCA_POOL = "5tGLudhm9pHtqbtfymvdarbD59AyMyYimXXwbFfzETV9";
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const NV_POOL = "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6";
const exactBody = BuildSchema.parse(rec.buyExact.body);
// Multi-hop body assembled from the multi-hop route recorded live earlier (routes.json); the later re-recording of the same
// query came back single-hop, which itself shows routes change minute to minute.
const mh = routes.nvdaxMultiHop;
const multiBody = BuildSchema.parse({
  inputMint: mh.usdc, outputMint: mh.nvdax, inAmount: "250000000", outAmount: "194230168", otherAmountThreshold: "193259018", priceImpactPct: "0.0014",
  routePlan: mh.route.map((h) => ({ swapInfo: { ammKey: h.ammKey, label: h.label, inputMint: h.inputMint, outputMint: h.outputMint, inAmount: h.inAmount, outAmount: h.outAmount }, percent: h.percent, bps: h.bps })),
});
const want = (o: object) => ({ inputMint: USDC_MINT, outputMint: GLDX, amount: 250_000_000n, poolAddress: ORCA_POOL, dexLabel: "Whirlpool", ...o });

describe("Jupiter /build schema and identity (recorded live responses)", () => {
  it("recorded single-hop quote is pool-exact only for the matching CoinGecko pool", () => {
    const ok = toLegQuote(exactBody, want({}), 16);
    expect(ok.ok && ok.quote.identity.status).toBe("pool-exact");
    const other = toLegQuote(exactBody, want({ poolAddress: "SomeOtherPool1111111111111111111111111111111" }), 16);
    expect(other.ok && other.quote.identity.status).toBe("dex-restricted");
  });
  it("keeps exact raw integers as bigint and never keeps instructions", () => {
    const r = toLegQuote(exactBody, want({}), 16);
    if (!r.ok) throw new Error("expected ok");
    expect(typeof r.quote.outAmount).toBe("bigint");
    expect(r.quote.outAmount.toString()).toBe(exactBody.outAmount);
    expect(JSON.stringify(r.quote, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).not.toContain("swapInstruction");
    expect(r.quote.computeUnitPrice === null || r.quote.computeUnitPrice >= 0n).toBe(true);
  });
  it("multi-hop recorded quote is DEX-restricted, never pool-exact", () => {
    const r = toLegQuote(multiBody, { inputMint: USDC_MINT, outputMint: NVDAX, amount: 250_000_000n, poolAddress: NV_POOL, dexLabel: "Raydium CLMM" }, null);
    if (!r.ok) throw new Error("expected ok");
    expect(r.quote.identity.status).toBe("dex-restricted");
    expect(r.quote.route.length).toBeGreaterThan(1);
  });
  it("rejects quotes whose mints or amount differ from the request", () => {
    expect(toLegQuote(exactBody, want({ outputMint: NVDAX }), 16)).toMatchObject({ ok: false, kind: "invalid_quote" });
    expect(toLegQuote(exactBody, want({ amount: 1n }), 16)).toMatchObject({ ok: false, kind: "invalid_quote" });
  });
  it("maps recorded error bodies", () => {
    expect(mapError(rec.noRoute.status, rec.noRoute.body).kind).toBe("no_route");
    expect(mapError(rec.insufficient.status, rec.insufficient.body).kind).toBe("insufficient_liquidity");
    expect(mapError(429, {}).kind).toBe("rate_limited");
    expect(mapError(500, null).kind).toBe("upstream_error");
  });
});

describe("quoteLeg probing never substitutes a pool", () => {
  const raw = (b: typeof exactBody) => ({ ok: true as const, body: b });
  it("stops at the first pool-exact attempt", async () => {
    const calls: (number | null | undefined)[] = [];
    const r = await quoteLeg({ ...want({}), taker: "t" }, [16, 24, null], async (p) => { calls.push(p.maxAccounts); return raw(p.maxAccounts === 16 ? exactBody : exactBody); });
    expect(r.ok && r.quote.identity.status).toBe("pool-exact");
    expect(calls).toEqual([16]);
  });
  it("falls through ladder, then returns a labelled DEX-restricted quote if nothing is exact", async () => {
    const r = await quoteLeg({ inputMint: USDC_MINT, outputMint: NVDAX, amount: 250_000_000n, poolAddress: NV_POOL, dexLabel: "Raydium CLMM", taker: "t" }, [16, 24, null], async () => raw(multiBody));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.quote.identity.status).toBe("dex-restricted"); expect(r.quote.attempts).toHaveLength(3); }
  });
  it("returns the last error when no attempt routes", async () => {
    const r = await quoteLeg({ ...want({}), taker: "t" }, [16, null], async () => ({ ok: false, kind: "no_route", message: "No routes found" }));
    expect(r).toMatchObject({ ok: false, kind: "no_route" });
  });
  it("stops probing on rate limit instead of hammering the API", async () => {
    let n = 0;
    const r = await quoteLeg({ ...want({}), taker: "t" }, [16, 24, null], async () => { n++; return { ok: false, kind: "rate_limited", message: "x" }; });
    expect(n).toBe(1);
    expect(r).toMatchObject({ ok: false, kind: "rate_limited" });
  });
});

describe("rawBuild request construction", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); _queueForTests.setMinGap(0); });
  it("sends dexes + dynamicSwap=false, exact amount, and the key only as a header when configured", async () => {
    _queueForTests.setMinGap(0);
    vi.stubEnv("JUPITER_API_KEY", "jup_test_key_value");
    let seen: { url: string; headers: Record<string, string> } | null = null;
    vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string> }) => {
      seen = { url, headers: init.headers };
      return new Response(JSON.stringify(rec.buyExact.body), { status: 200 });
    });
    const r = await rawBuild({ inputMint: USDC_MINT, outputMint: GLDX, amount: 250_000_000n, dexLabel: "Whirlpool", taker: "T", maxAccounts: 16 });
    expect(r.ok).toBe(true);
    const u = new URL(seen!.url);
    expect(u.pathname).toBe("/swap/v2/build");
    expect(u.searchParams.get("dexes")).toBe("Whirlpool");
    expect(u.searchParams.get("dynamicSwap")).toBe("false");
    expect(u.searchParams.get("amount")).toBe("250000000");
    expect(u.searchParams.has("excludeDexes")).toBe(false);
    expect(seen!.headers["x-api-key"]).toBe("jup_test_key_value");
    expect(seen!.url).not.toContain("jup_test_key_value");
  });
  it("returns invalid_quote for an unexpected response shape", async () => {
    _queueForTests.setMinGap(0);
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ hello: "world" }), { status: 200 }));
    const r = await rawBuild({ inputMint: USDC_MINT, outputMint: GLDX, amount: 1n, dexLabel: "Whirlpool", taker: "T" });
    expect(r).toMatchObject({ ok: false, kind: "invalid_quote" });
  });
});

describe("rate-limited serial queue", () => {
  it("serialises jobs and enforces the minimum gap", async () => {
    let t = 0; const starts: number[] = []; const sleeps: number[] = [];
    const q = new RateLimitedQueue(2300, () => t, async (ms) => { sleeps.push(ms); t += ms; });
    await Promise.all([1, 2, 3].map((i) => q.run(async () => { starts.push(t); t += 100; return i; })));
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(2300);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(2300);
  });
  it("keeps running after a failed job", async () => {
    const q = new RateLimitedQueue(0);
    await expect(q.run(async () => { throw new Error("x"); })).rejects.toThrow();
    await expect(q.run(async () => 7)).resolves.toBe(7);
  });
});
