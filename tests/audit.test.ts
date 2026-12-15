import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cgPools from "./fixtures/cg_token_pools.json";
import cgTrades from "./fixtures/cg_trades.json";
import cgSol from "./fixtures/cg_sol_price.json";
import routes from "./fixtures/routes.json";
import solFx from "./fixtures/solana_mints.json";
import { clearCache } from "@/lib/cache";
import { BuildSchema, jupiterBacklog, quoteLeg, quoteLegCached, rawBuild, toLegQuote, _queueForTests } from "@/lib/jupiter";
import { _resetRateLimits, rateLimit, rateLimitTableSize } from "@/lib/api/http";
import { cached, cacheSize } from "@/lib/cache";
import { handleQuote, handleRisk, handleScan, handleToken } from "@/lib/api/handlers";
import { estimateNetworkCost } from "@/lib/costs";
import { parseMint } from "@/lib/solana";
import { USDC_MINT } from "@/lib/types";

const GLDX = "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re";
const TAKER = "GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ";
const usdc = cgPools.body.data.filter((d) => d.relationships.base_token.data.id.endsWith(GLDX) && d.relationships.quote_token.data.id.endsWith(USDC_MINT));
const [A, B] = usdc.map((d) => d.attributes.address);
const lastTrade = Math.max(...cgTrades.body.data.map((d) => Date.parse(d.attributes.block_timestamp)));
const cu = (p: bigint) => { const b = Buffer.alloc(9); b[0] = 3; b.writeBigUInt64LE(p, 1); return b.toString("base64"); };
const body = (rec: typeof routes.gldx.buy, pool: string) => ({
  inputMint: rec.route[0].inMint, outputMint: rec.route[0].outMint, inAmount: rec.inAmount, outAmount: rec.outAmount,
  otherAmountThreshold: rec.minOut, priceImpactPct: rec.priceImpactPct,
  routePlan: [{ swapInfo: { ammKey: pool, label: "x", inputMint: rec.route[0].inMint, outputMint: rec.route[0].outMint, inAmount: rec.route[0].in, outAmount: rec.route[0].out }, percent: 100, bps: 10000 }],
  computeBudgetInstructions: [{ data: cu(1666n) }],
});
type Mode = { jup?: "throw" | "429" | "ok"; cg?: "throw" | "404" | "ok"; sol?: number };
function stub(m: Mode = {}) {
  vi.stubGlobal("fetch", async (url: string) => {
    const u = new URL(url);
    if (u.host === "pro-api.coingecko.com") {
      if (m.cg === "throw") throw new TypeError("fetch failed");
      if (m.cg === "404") return new Response("{}", { status: 404 });
      if (/\/tokens\/[^/]+\/pools/.test(u.pathname)) return new Response(JSON.stringify(cgPools.body));
      if (/\/trades$/.test(u.pathname)) return new Response(JSON.stringify(cgTrades.body));
      if (u.pathname.endsWith("/simple/price")) return new Response(JSON.stringify(m.sol === undefined ? cgSol.body : { solana: { usd: m.sol } }));
      return new Response("{}", { status: 404 });
    }
    if (m.jup === "throw") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    if (m.jup === "429") return new Response("{}", { status: 429 });
    const buy = u.searchParams.get("inputMint") === USDC_MINT;
    return new Response(JSON.stringify(buy ? body(routes.gldx.buy as never, A) : body(routes.gldx.sell as never, B)));
  });
}
const post = (payload: unknown, h: Record<string, string> = {}) => new Request("http://localhost:3000/api/quote", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000", ...h }, body: JSON.stringify(payload) });
const good = { mint: GLDX, buyPool: A, sellPool: B, sizeUsd: "250", taker: TAKER };
const get = (p = "/api/scan") => new Request("http://localhost:3000" + p);

beforeEach(() => {
  clearCache(); _resetRateLimits(); _queueForTests.setMinGap(0);
  vi.stubEnv("COINGECKO_PRO_API_KEY", "k"); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(lastTrade + 60_000);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("A. external failure handling", () => {
  it("A1 Jupiter network error/timeout becomes an upstream_error leg, not an exception", async () => {
    stub({ jup: "throw" });
    const r = await rawBuild({ inputMint: USDC_MINT, outputMint: GLDX, amount: 1n, dexLabel: "Whirlpool", taker: TAKER });
    expect(r).toMatchObject({ ok: false, kind: "upstream_error" });
  });
  it("A2 a Jupiter timeout during /api/quote yields an UNVERIFIED result (HTTP 200), not a 500", async () => {
    stub({ jup: "throw" });
    const res = await handleQuote(post(good));
    expect(res.status).toBe(200);
    expect((await res.json()).evaluation.state).toBe("unverified");
  });
  it("A3 a CoinGecko network error maps to 502 upstream_error, not 500 internal_error", async () => {
    stub({ cg: "throw" });
    const res = await handleToken(get("/api/token/x"), GLDX);
    expect(res.status).toBe(502);
  });
  it("A4 an unknown token (CoinGecko 404) maps to 404 token_not_found", async () => {
    stub({ cg: "404" });
    const res = await handleToken(get("/api/token/x"), GLDX);
    expect(res.status).toBe(404);
  });
  it("A5 rate-limited / failed Jupiter results are not cached", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => { n++; return new Response("{}", { status: 429 }); });
    await quoteLegCached({ inputMint: USDC_MINT, outputMint: GLDX, amount: 5n, dexLabel: "Whirlpool", taker: TAKER, poolAddress: A });
    const first = n;
    await quoteLegCached({ inputMint: USDC_MINT, outputMint: GLDX, amount: 5n, dexLabel: "Whirlpool", taker: TAKER, poolAddress: A });
    expect(n).toBeGreaterThan(first);
  }, 30000);
});

describe("B. input validation", () => {
  it("B1 base58-looking but non-32-byte mints are rejected with 400 (not 500/502)", async () => {
    stub();
    const bad = "1".repeat(44);
    expect((await handleRisk(get(), bad)).status).toBe(400);
    expect((await handleToken(get(), bad)).status).toBe(400);
  });
  it("B2 an SPL token ACCOUNT (not a mint) is reported as 422 not_a_token_mint, not 500", async () => {
    stub();
    const tokenAccountSized = Buffer.alloc(165);
    expect(() => parseMint(solFx.mints.usdc.mint, solFx.mints.usdc.owner!, tokenAccountSized)).toThrow(/not an SPL|not a valid mint/i);
  });
});

describe("C. financial integrity", () => {
  it("C1 a zero/negative SOL price cannot produce a zero network cost", async () => {
    expect(() => estimateNetworkCost({ legs: 2, computeUnitPrices: [1n, 1n], solUsd: "0" })).toThrow();
    stub({ sol: 0 });
    const j = await (await handleQuote(post(good))).json();
    expect(j.evaluation.networkCost === null || BigInt(j.evaluation.networkCost.usdcRaw) > 0n).toBe(true);
    expect(["unverified", "not_profitable"]).toContain(j.evaluation.state);
  });
  it("C2 a quote whose single hop amounts disagree with the quote totals is not accepted as pool-exact", () => {
    const b = BuildSchema.parse(body(routes.gldx.buy as never, A));
    b.routePlan[0].swapInfo.outAmount = String(BigInt(b.outAmount) - 1000n);
    const r = toLegQuote(b, { inputMint: USDC_MINT, outputMint: GLDX, amount: 250_000_000n, poolAddress: A, dexLabel: "Whirlpool" }, 16);
    expect(r.ok && r.quote.identity.status === "pool-exact").toBe(false);
  });
  it("C3 response quotedAt is anchored to the OLDEST leg quote, not to response time", async () => {
    stub();
    const res = await quoteLeg({ inputMint: USDC_MINT, outputMint: GLDX, amount: 250_000_000n, dexLabel: "Whirlpool", taker: TAKER, poolAddress: A });
    expect(res.ok).toBe(true);
    const j1 = await (await handleQuote(post(good))).json();
    vi.setSystemTime(lastTrade + 60_000 + 7_000); // cached legs are 7s old
    const j2 = await (await handleQuote(post(good, { "x-forwarded-for": "9.9.9.9" }))).json();
    expect(j2.quotedAt).toBeLessThanOrEqual(j1.quotedAt + 1); // reuse of a cached leg must not refresh the expiry clock
  });
});

describe("D. abuse resistance", () => {
  it("D1 unauthenticated GET endpoints are throttled per client", async () => {
    stub();
    let last = 200;
    for (let i = 0; i < 400; i++) { last = (await handleScan(get("/api/scan?mode=evil"))).status; if (last === 429) break; }
    expect(last).toBe(429);
  });
  it("D2 spoofing x-forwarded-for cannot bypass the GLOBAL quote cap (per-client key is client-controlled)", async () => {
    stub();
    const statuses = [];
    for (let i = 0; i < 50; i++) statuses.push((await handleQuote(post({ ...good, sizeUsd: "1" }, { "x-forwarded-for": `1.2.3.${i}` }))).status);
    expect(statuses.filter((x) => x === 429).length).toBeGreaterThan(0);
  });
  it("D3 quote requests are refused (503 busy) when the serialized Jupiter queue is backed up", async () => {
    stub();
    const gate: { release: () => void } = { release: () => {} };
    const hold = new Promise<void>((r) => (gate.release = r));
    const jobs = Array.from({ length: 14 }, () => _queueForTests.run(() => hold));
    const res = await handleQuote(post(good));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "busy" });
    gate.release(); await Promise.all(jobs);
    expect(jupiterBacklog()).toBe(0);
  });
});

describe("E. bounded memory", () => {
  it("E1 the TTL cache evicts instead of growing without bound", async () => {
    for (let i = 0; i < 2500; i++) await cached("k" + i, 1, async () => i);
    expect(cacheSize()).toBeLessThanOrEqual(1001);
  });
  it("E2 the rate-limit table drops expired windows", () => {
    for (let i = 0; i < 3000; i++) rateLimit("c" + i, 5, 1, 0);
    rateLimit("fresh", 5, 1000, 10_000);
    expect(rateLimitTableSize()).toBeLessThan(3000);
  });
});
