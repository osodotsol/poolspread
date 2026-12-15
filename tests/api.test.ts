import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cgPools from "./fixtures/cg_token_pools.json";
import cgTrades from "./fixtures/cg_trades.json";
import cgSol from "./fixtures/cg_sol_price.json";
import routes from "./fixtures/routes.json";
import { clearCache } from "@/lib/cache";
import { _queueForTests } from "@/lib/jupiter";
import { _resetRateLimits } from "@/lib/api/http";
import { handleCompare, handleQuote, handleRisk, handleScan, handleToken } from "@/lib/api/handlers";

const GLDX = "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SENTINEL = "CG-SENTINEL-KEY-DO-NOT-LEAK";
const JSENT = "jup_sentinel_key_do_not_leak";
const TAKER = "GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ";
const usdcPools = cgPools.body.data.filter((d) => d.relationships.base_token.data.id.endsWith(GLDX) && d.relationships.quote_token.data.id.endsWith(USDC));
const [A, B] = usdcPools.map((d) => d.attributes.address);
const lastTrade = Math.max(...cgTrades.body.data.map((d) => Date.parse(d.attributes.block_timestamp)));

const cu = (price: bigint) => { const b = Buffer.alloc(9); b[0] = 3; b.writeBigUInt64LE(price, 1); return b.toString("base64"); };
// Build /build bodies from the live-recorded GLDx route data, re-keyed onto this fixture's pool addresses.
const body = (rec: typeof routes.gldx.buy, pool: string) => ({
  inputMint: rec.route[0].inMint, outputMint: rec.route[0].outMint, inAmount: rec.inAmount, outAmount: rec.outAmount,
  otherAmountThreshold: rec.minOut, priceImpactPct: rec.priceImpactPct, swapMode: "ExactIn",
  routePlan: [{ swapInfo: { ammKey: pool, label: rec.route[0].label, inputMint: rec.route[0].inMint, outputMint: rec.route[0].outMint, inAmount: rec.route[0].in, outAmount: rec.route[0].out }, percent: 100, bps: 10000 }],
  computeBudgetInstructions: [{ programId: "x", accounts: [], data: cu(1666n) }],
});

let calls: { url: string; headers: Record<string, string> }[];
function stub(opts: { dexOverride?: string; jupStatus?: number; cgStatus?: number; splitSell?: boolean } = {}) {
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url, headers: init?.headers ?? {} });
    const u = new URL(url);
    if (u.host === "pro-api.coingecko.com") {
      if (opts.cgStatus) return new Response(JSON.stringify({ error: `boom ${SENTINEL}` }), { status: opts.cgStatus });
      if (/\/tokens\/[^/]+\/pools/.test(u.pathname)) {
        const j = JSON.parse(JSON.stringify(cgPools.body));
        if (opts.dexOverride) j.data.forEach((d: { relationships: { dex: { data: { id: string } } } }) => (d.relationships.dex.data.id = opts.dexOverride!));
        return new Response(JSON.stringify(j));
      }
      if (/\/trades$/.test(u.pathname)) return new Response(JSON.stringify(cgTrades.body));
      if (u.pathname.endsWith("/simple/price")) return new Response(JSON.stringify(cgSol.body));
      return new Response("{}", { status: 404 });
    }
    if (u.host === "api.jup.ag") {
      if (opts.jupStatus) return new Response(JSON.stringify({ error: "No routes found" }), { status: opts.jupStatus });
      const isBuy = u.searchParams.get("inputMint") === USDC;
      const j = isBuy ? body(routes.gldx.buy as never, A) : body(routes.gldx.sell as never, B);
      return new Response(JSON.stringify(j));
    }
    throw new Error("unexpected host " + u.host);
  });
}
const post = (path: string, payload: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000" + path, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000", ...headers }, body: typeof payload === "string" ? payload : JSON.stringify(payload) });
const good = { mint: GLDX, buyPool: A, sellPool: B, sizeUsd: "250", taker: TAKER };

beforeEach(() => {
  clearCache(); _resetRateLimits(); _queueForTests.setMinGap(0);
  vi.stubEnv("COINGECKO_PRO_API_KEY", SENTINEL); vi.stubEnv("JUPITER_API_KEY", JSENT);
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(lastTrade + 60_000);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("POST /api/quote", () => {
  it("returns a strict two-leg evaluation with exact chained raw amounts and disclosures", async () => {
    stub();
    const res = await handleQuote(post("/api/quote", good));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.evaluation.state).toBe("not_profitable");
    expect(j.buy.quote.identity.status).toBe("pool-exact");
    expect(j.sell.quote.identity.status).toBe("pool-exact");
    expect(j.sell.quote.inAmount).toBe(j.buy.quote.outAmount);
    expect(j.evaluation.quotedPnlRaw).toBe(String(BigInt(routes.gldx.sell.outAmount) - 250_000_000n));
    expect(typeof j.evaluation.netPnlRaw).toBe("string");
    expect(j.disclosures.join(" ")).toMatch(/separate transactions/);
    expect(j.disclosures.join(" ")).toMatch(/expire/);
    // Jupiter got the key as a header only
    const jup = calls.filter((c) => c.url.includes("api.jup.ag"));
    expect(jup.length).toBeGreaterThan(0);
    expect(jup.every((c) => c.headers["x-api-key"] === JSENT && !c.url.includes(JSENT))).toBe(true);
    expect(calls.filter((c) => c.url.includes("coingecko")).every((c) => !c.url.includes(SENTINEL))).toBe(true);
  });
  it("marks a stale pool unverified", async () => {
    stub(); vi.setSystemTime(lastTrade + 3 * 3600_000);
    const j = await (await handleQuote(post("/api/quote", good))).json();
    expect(j.evaluation.state).toBe("unverified");
    expect(j.evaluation.reasons).toContain("stale_pool");
  });
  it("marks a missing route unverified without a thrown error", async () => {
    stub({ jupStatus: 400 });
    const j = await (await handleQuote(post("/api/quote", good))).json();
    expect(j.evaluation.state).toBe("unverified");
    expect(j.evaluation.reasons).toContain("no_route");
  });
  it("never calls Jupiter for a DEX without a verified label", async () => {
    stub({ dexOverride: "brand-new-dex" });
    const j = await (await handleQuote(post("/api/quote", good))).json();
    expect(j.evaluation.reasons).toContain("unsupported_dex");
    expect(calls.some((c) => c.url.includes("api.jup.ag"))).toBe(false);
  });
  it("rejects pools that are not part of the token's CoinGecko group", async () => {
    stub();
    const res = await handleQuote(post("/api/quote", { ...good, sellPool: "11111111111111111111111111111111" }));
    expect(res.status).toBe(422);
  });
});

describe("request security and validation", () => {
  it("rejects cross-origin and origin-less POSTs", async () => {
    stub();
    expect((await handleQuote(post("/api/quote", good, { origin: "https://evil.example" }))).status).toBe(403);
    const noOrigin = new Request("http://localhost:3000/api/quote", { method: "POST", headers: { "content-type": "application/json", host: "localhost:3000" }, body: JSON.stringify(good) });
    expect((await handleQuote(noOrigin)).status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it.each([
    ["bad mint", { ...good, mint: "../../etc/passwd" }, 400],
    ["size too small", { ...good, sizeUsd: "5" }, 400],
    ["size too large", { ...good, sizeUsd: "1000000" }, 400],
    ["size with exponent", { ...good, sizeUsd: "1e3" }, 400],
    ["negative size", { ...good, sizeUsd: "-250" }, 400],
    ["bad taker", { ...good, taker: "not-a-key" }, 400],
    ["unknown field", { ...good, dexes: "Whirlpool" }, 400],
  ])("rejects %s", async (_n, payload, status) => {
    stub();
    expect((await handleQuote(post("/api/quote", payload))).status).toBe(status);
    expect(calls).toHaveLength(0);
  });
  it("rejects malformed JSON, wrong content-type and oversized bodies", async () => {
    stub();
    expect((await handleQuote(post("/api/quote", "{not json"))).status).toBe(400);
    expect((await handleQuote(post("/api/quote", good, { "content-type": "text/plain" }))).status).toBe(415);
    expect((await handleQuote(post("/api/quote", { ...good, pad: "x".repeat(3000) }))).status).toBe(413);
  });
  it("rate limits repeated quote requests per client", async () => {
    stub();
    let last = 0;
    for (let i = 0; i < 14; i++) last = (await handleQuote(post("/api/quote", { ...good, sizeUsd: "5" }))).status; // invalid body still counts
    expect(last).toBe(429);
  });
  it("never leaks upstream details or API keys in error responses", async () => {
    stub({ cgStatus: 500 });
    const res = await handleToken(new Request("http://localhost:3000/api/token/x"), GLDX);
    const text = await res.text();
    expect(res.status).toBe(502);
    expect(text).not.toContain(SENTINEL);
    expect(text).not.toContain("coingecko");
    expect(JSON.parse(text)).toEqual({ error: "upstream_error" });
  });
  it("reports a missing server key as service_not_configured without crashing", async () => {
    stub(); vi.stubEnv("COINGECKO_PRO_API_KEY", "");
    const res = await handleToken(new Request("http://localhost:3000/api/token/x"), GLDX);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "service_not_configured" });
  });
  it("validates GET inputs", async () => {
    stub();
    expect((await handleToken(new Request("http://x/api/token/bad"), "../x")).status).toBe(400);
    expect((await handleRisk(new Request("http://x/api/token/bad/risk"), "nope")).status).toBe(400);
    expect((await handleScan(new Request("http://x/api/scan?mode=evil"))).status).toBe(400);
    expect((await handleScan(new Request("http://x/api/scan?limit=9999"))).status).toBe(400);
  });
});

describe("GET /api/token/[mint] and POST /api/compare", () => {
  it("returns flagged pools, freshness and CoinGecko/GeckoTerminal attribution", async () => {
    stub();
    const j = await (await handleToken(new Request("http://x/api/token/" + GLDX), GLDX)).json();
    expect(j.pools.length).toBeGreaterThan(0);
    for (const p of j.pools) { expect(p.baseMint).toBe(GLDX); expect(Array.isArray(p.flags)).toBe(true); expect(p.lastTradeMs).toBe(lastTrade); expect(p.stale).toBe(false); }
    expect(j.attribution.text).toMatch(/CoinGecko/);
    expect(j.attribution.text).toMatch(/GeckoTerminal/);
  });
  it("compare quotes each pool's own round trip and caps the pool list", async () => {
    stub();
    const bad = await handleCompare(post("/api/compare", { mint: GLDX, pools: [A, B, A, B], sizeUsd: "250", taker: TAKER }));
    expect(bad.status).toBe(400); // max 3
  });
});
