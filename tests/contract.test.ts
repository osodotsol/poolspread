import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cgPools from "./fixtures/cg_token_pools.json";
import cgTrades from "./fixtures/cg_trades.json";
import cgSol from "./fixtures/cg_sol_price.json";
import cgMulti from "./fixtures/cg_token_multi.json";
import routes from "./fixtures/routes.json";
import solFx from "./fixtures/solana_mints.json";
import { clearCache } from "@/lib/cache";
import { _queueForTests } from "@/lib/jupiter";
import { _resetRateLimits } from "@/lib/api/http";
import { handleCompare, handleQuote, handleRisk, handleScan, handleToken } from "@/lib/api/handlers";
import { USDC_MINT } from "@/lib/types";

/**
 * Backend <-> frontend contract. The field paths below are exactly the ones the components read
 * (extracted from src/components/*.tsx). If a handler stops returning one, the UI would break silently.
 */
const GLDX = "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re";
const TAKER = "GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ";
const usdc = cgPools.body.data.filter((d) => d.relationships.base_token.data.id.endsWith(GLDX) && d.relationships.quote_token.data.id.endsWith(USDC_MINT));
const [A, B] = usdc.map((d) => d.attributes.address);
const last = Math.max(...cgTrades.body.data.map((d) => Date.parse(d.attributes.block_timestamp)));
const cu = (p: bigint) => { const b = Buffer.alloc(9); b[0] = 3; b.writeBigUInt64LE(p, 1); return b.toString("base64"); };
const jb = (rec: typeof routes.gldx.buy, pool: string) => ({
  inputMint: rec.route[0].inMint, outputMint: rec.route[0].outMint, inAmount: rec.inAmount, outAmount: rec.outAmount, otherAmountThreshold: rec.minOut, priceImpactPct: rec.priceImpactPct,
  routePlan: [{ swapInfo: { ammKey: pool, label: "Whirlpool", inputMint: rec.route[0].inMint, outputMint: rec.route[0].outMint, inAmount: rec.route[0].in, outAmount: rec.route[0].out }, percent: 100, bps: 10000 }],
  computeBudgetInstructions: [{ data: cu(1666n) }],
});
const get = (o: unknown, path: string) => path.split(".").reduce<unknown>((x, k) => (x == null ? undefined : (x as Record<string, unknown>)[k]), o);
const has = (o: unknown, paths: string[]) => { for (const p of paths) expect(get(o, p), `missing ${p}`).not.toBeUndefined(); };

beforeEach(() => {
  clearCache(); _resetRateLimits(); _queueForTests.setMinGap(0);
  vi.stubEnv("COINGECKO_PRO_API_KEY", "k"); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(last + 60_000);
  vi.stubGlobal("fetch", async (url: string) => {
    const u = new URL(url);
    if (u.host === "pro-api.coingecko.com") {
      if (/\/tokens\/multi\//.test(u.pathname)) return new Response(JSON.stringify(cgMulti.body));
      if (/\/pools\/[^/]+\/trades$/.test(u.pathname)) return new Response(JSON.stringify(cgTrades.body));
      if (/\/pools(\?|$)/.test(u.pathname + u.search)) return new Response(JSON.stringify(cgPools.body));
      if (u.pathname.endsWith("/simple/price")) return new Response(JSON.stringify(cgSol.body));
      return new Response("{}", { status: 404 });
    }
    const buy = u.searchParams.get("inputMint") === USDC_MINT;
    return new Response(JSON.stringify(buy ? jb(routes.gldx.buy as never, A) : jb(routes.gldx.sell as never, B)));
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

const post = (path: string, b: unknown) => new Request("http://localhost:3000" + path, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000" }, body: JSON.stringify(b) });

describe("contract: GET /api/scan (Scanner.tsx)", () => {
  it("returns groups with every field the scanner reads, and a symbols map", async () => {
    const j = await (await handleScan(new Request("http://x/api/scan?mode=top&limit=8"))).json();
    expect(Array.isArray(j.groups)).toBe(true);
    expect(j.groups.length).toBeGreaterThan(0);
    has(j.groups[0], ["mint", "pools", "comparablePools", "displayedSpreadBps", "totalReserveUsd"]);
    expect(Object.prototype.hasOwnProperty.call(j.groups[0], "rwa")).toBe(true); // null for non-RWA, object for RWA
    expect(typeof j.symbols).toBe("object");
    expect(typeof j.scannedTokens).toBe("number");
  });
});

describe("contract: GET /api/token/[mint] (TokenDetail.tsx)", () => {
  it("returns meta + pool rows with all displayed fields", async () => {
    const j = await (await handleToken(new Request("http://x"), GLDX)).json();
    has(j, ["meta.decimals", "meta.symbol", "meta.name", "fetchedAt", "pools"]);
    for (const p of j.pools) {
      has(p, ["address", "dexName", "dexId", "quoteMint", "basePriceUsd", "reserveUsd", "volumeUsd.h24", "txCount.h1", "flags", "jupiterLabel", "lastTradeMs", "stale"]);
      expect(Array.isArray(p.flags)).toBe(true);
    }
  });
});

describe("contract: GET /api/token/[mint]/risk (TokenDetail.tsx Risk)", () => {
  it("wraps the report under `report` with the fields the panel renders", async () => {
    const x = solFx.mints.gldx;
    const conn = { getAccountInfo: async () => ({ owner: { toBase58: () => x.owner }, data: Buffer.from(x.dataB64!, "base64") }), getTokenLargestAccounts: async () => { throw new Error("429"); } };
    const { inspectMint } = await import("@/lib/solana");
    await inspectMint(GLDX, conn as never); // primes the cache with the recorded mint
    const j = await (await handleRisk(new Request("http://x"), GLDX)).json();
    has(j.report, ["program", "decimals", "supplyRaw", "extensions", "findings", "holders", "holdersUnavailable"]);
    for (const f of j.report.findings) has(f, ["id", "level", "title", "detail"]);
    expect(typeof j.report.supplyRaw).toBe("string"); // bigint on the wire
    expect(["info", "notice", "attention"]).toContain(j.report.findings[0].level);
  });
});

describe("contract: POST /api/quote and /api/compare (QuotePanel.tsx)", () => {
  const body = { mint: GLDX, buyPool: A, sellPool: B, sizeUsd: "250", taker: TAKER };
  it("quote: evaluation, legs, ttl and disclosures, with bigint amounts as strings", async () => {
    const j = await (await handleQuote(post("/api/quote", body))).json();
    has(j, ["evaluation.state", "evaluation.reasons", "evaluation.messages", "evaluation.inputRaw", "evaluation.tokenRaw", "evaluation.sellOutRaw", "evaluation.quotedPnlRaw",
      "evaluation.quotedPnlBps", "evaluation.netPnlRaw", "evaluation.netPnlBps", "evaluation.worstCasePnlRaw", "evaluation.networkCost.usdcRaw", "evaluation.networkCost.assumptions",
      "quotedAt", "quoteTtlMs", "buyPool", "disclosures"]);
    for (const leg of [j.buy, j.sell]) {
      expect(leg.ok).toBe(true);
      has(leg.quote, ["dexLabel", "inputMint", "inAmount", "outAmount", "minOutAmount", "priceImpactPct", "route", "identity.status", "identity.reasons", "attempts"]);
      has(leg.quote.route[0], ["ammKey", "label", "percent"]);
      for (const k of ["inAmount", "outAmount", "minOutAmount"]) expect(typeof leg.quote[k]).toBe("string");
    }
    for (const k of ["inputRaw", "tokenRaw", "sellOutRaw", "quotedPnlRaw", "netPnlRaw", "worstCasePnlRaw"]) expect(typeof j.evaluation[k]).toBe("string");
    expect(typeof j.evaluation.networkCost.usdcRaw).toBe("string");
    expect(JSON.stringify(j)).not.toMatch(/\d{16,}n\b/);
  });
  it("failed leg shape matches what Leg() renders (ok:false, kind, message)", async () => {
    vi.stubGlobal("fetch", async (url: string) => new URL(url).host === "api.jup.ag" ? new Response('{"error":"No routes found"}', { status: 400 }) : (await (globalThis as { __f?: typeof fetch }).__f?.(url)) as Response);
    // route CoinGecko calls through a fresh stub
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      if (u.host === "api.jup.ag") return new Response('{"error":"No routes found"}', { status: 400 });
      if (/\/trades$/.test(u.pathname)) return new Response(JSON.stringify(cgTrades.body));
      if (u.pathname.endsWith("/simple/price")) return new Response(JSON.stringify(cgSol.body));
      return new Response(JSON.stringify(cgPools.body));
    });
    const j = await (await handleQuote(post("/api/quote", body))).json();
    expect(j.buy).toMatchObject({ ok: false, kind: "no_route" });
    expect(typeof j.buy.message).toBe("string");
    expect(j.sell).toMatchObject({ ok: false, kind: "skipped" });
    expect(j.evaluation.state).toBe("unverified");
  });
  it("compare: results[] items have the quote shape and buyPool", async () => {
    const j = await (await handleCompare(post("/api/compare", { mint: GLDX, pools: [A], sizeUsd: "250", taker: TAKER }))).json();
    expect(j.results).toHaveLength(1);
    has(j.results[0], ["buyPool", "evaluation.state", "quotedAt", "quoteTtlMs"]);
    expect(Array.isArray(j.disclosures)).toBe(true);
  });
  it("client-side size rule equals the server rule ($10..$100,000, max 2dp)", async () => {
    const ok = async (s: string) => (await handleQuote(post("/api/quote", { ...body, sizeUsd: s }))).status !== 400;
    const re = /^\d{1,6}(\.\d{1,2})?$/; // identical regex is used in QuotePanel.tsx
    for (const [s, valid] of [["10", true], ["9.99", false], ["100000", true], ["100000.01", false], ["250.5", true], ["250.555", false]] as const) {
      expect(re.test(s) && Number(s) >= 10 && Number(s) <= 100000).toBe(valid);
      expect(await ok(s)).toBe(valid);
    }
  });
});
