import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cgPools from "./fixtures/cg_token_pools.json";
import cgTrades from "./fixtures/cg_trades.json";
import cgSol from "./fixtures/cg_sol_price.json";
import cgMulti from "./fixtures/cg_token_multi.json";
import routes from "./fixtures/routes.json";
import { clearCache } from "@/lib/cache";
import { _queueForTests } from "@/lib/jupiter";
import { _resetRateLimits } from "@/lib/api/http";
import { handleQuote, handleScan, handleToken } from "@/lib/api/handlers";
import { evaluateTwoLeg } from "@/lib/twoLeg";
import { USDC_MINT } from "@/lib/types";

const GLDX = "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re";
const OTHER1 = "AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P";
const OTHER2 = "3maK8amcCxaCg21BBdMyJeBjcUcWcLDzMNmAG8nupump";
const TAKER = "GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ";
const usdc = cgPools.body.data.filter((d) => d.relationships.base_token.data.id.endsWith(GLDX) && d.relationships.quote_token.data.id.endsWith(USDC_MINT));
const [A, B] = usdc.map((d) => d.attributes.address);
const lastTrade = Math.max(...cgTrades.body.data.map((d) => Date.parse(d.attributes.block_timestamp)));
const cu = (p: bigint) => { const b = Buffer.alloc(9); b[0] = 3; b.writeBigUInt64LE(p, 1); return b.toString("base64"); };
const jbody = (rec: typeof routes.gldx.buy, pool: string) => ({
  inputMint: rec.route[0].inMint, outputMint: rec.route[0].outMint, inAmount: rec.inAmount, outAmount: rec.outAmount,
  otherAmountThreshold: rec.minOut, priceImpactPct: rec.priceImpactPct,
  routePlan: [{ swapInfo: { ammKey: pool, label: "x", inputMint: rec.route[0].inMint, outputMint: rec.route[0].outMint, inAmount: rec.route[0].in, outAmount: rec.route[0].out }, percent: 100, bps: 10000 }],
  computeBudgetInstructions: [{ data: cu(1666n) }],
});

type Fail = "500" | "429" | "throw" | "badjson" | "malformed";
interface Mode {
  trades?: "empty" | "badts" | Fail;
  /** per-mint failure for /tokens/{mint}/pools */
  pools?: Record<string, Fail>;
  topPage?: Record<number, Fail>;
  meta?: Fail;
  rwaCats?: Record<string, Fail>; rwaList?: Fail;
  dropRelationships?: boolean;
}
const respond = (f: Fail): Response => {
  if (f === "throw") throw new TypeError("fetch failed");
  if (f === "429") return new Response("{}", { status: 429 });
  if (f === "500") return new Response("{}", { status: 500 });
  if (f === "badjson") return new Response("<html>nope", { status: 200 });
  return new Response(JSON.stringify({ unexpected: true }), { status: 200 });
};
const poolsBody = (drop?: boolean) => {
  const j = JSON.parse(JSON.stringify(cgPools.body));
  if (drop) j.data[0].relationships.dex.data = null;
  return j;
};
function stub(m: Mode = {}) {
  vi.stubGlobal("fetch", async (url: string) => {
    const u = new URL(url);
    if (u.host === "pro-api.coingecko.com") {
      const p = u.pathname;
      if (/\/trades$/.test(p)) {
        if (m.trades === "empty") return new Response(JSON.stringify({ data: [] }));
        if (m.trades === "badts") return new Response(JSON.stringify({ data: [{ attributes: { block_timestamp: "not-a-date", kind: "buy" } }] }));
        if (m.trades) return respond(m.trades);
        return new Response(JSON.stringify(cgTrades.body));
      }
      const tp = /\/tokens\/([^/]+)\/pools/.exec(p);
      if (tp) { const f = m.pools?.[tp[1]]; return f ? respond(f) : new Response(JSON.stringify(poolsBody(m.dropRelationships))); }
      if (/\/networks\/solana\/pools$/.test(p)) { const f = m.topPage?.[Number(u.searchParams.get("page"))]; return f ? respond(f) : new Response(JSON.stringify(poolsBody())); }
      if (p.includes("/tokens/multi/")) return m.meta ? respond(m.meta) : new Response(JSON.stringify(cgMulti.body));
      if (p.endsWith("/simple/price")) return new Response(JSON.stringify(cgSol.body));
      if (p.endsWith("/coins/list")) return m.rwaList ? respond(m.rwaList) : new Response(JSON.stringify([
        { id: "gold-x", platforms: { solana: GLDX } }, { id: "other-1", platforms: { solana: OTHER1 } }]));
      if (p.endsWith("/coins/markets")) {
        const cat = u.searchParams.get("category")!;
        const f = m.rwaCats?.[cat]; if (f) return respond(f);
        return new Response(JSON.stringify(cat === "tokenized-gold" ? [{ id: "gold-x", symbol: "gldx", name: "Gold xStock", total_volume: 5 }] : cat === "tokenized-stock" ? [{ id: "other-1", symbol: "oth", name: "Other", total_volume: 1 }] : []));
      }
      return new Response("{}", { status: 404 });
    }
    if (u.host === "api.jup.ag") {
      const isBuy = u.searchParams.get("inputMint") === USDC_MINT;
      return new Response(JSON.stringify(isBuy ? jbody(routes.gldx.buy as never, A) : jbody(routes.gldx.sell as never, B)));
    }
    throw new Error("unexpected host " + u.host);
  });
}
const tokenReq = () => new Request("http://x/api/token/" + GLDX);
const scanReq = (q = "mode=top&limit=16") => new Request("http://x/api/scan?" + q);
const post = (payload: unknown) => new Request("http://localhost:3000/api/quote", { method: "POST",
  headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000" }, body: JSON.stringify(payload) });
const quoteBody = { mint: GLDX, buyPool: A, sellPool: B, sizeUsd: "250", taker: TAKER };

beforeEach(() => {
  clearCache(); _resetRateLimits(); _queueForTests.setMinGap(0);
  vi.stubEnv("COINGECKO_PRO_API_KEY", "CG-TEST"); vi.stubEnv("JUPITER_API_KEY", "jup-test");
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(lastTrade + 60_000);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("#7 pool freshness: stale (evaluated) vs unknown (not evaluated)", () => {
  it("fresh: recent trade => fresh / stale=false", async () => {
    stub();
    const j = await (await handleToken(tokenReq(), GLDX)).json();
    for (const p of j.pools) expect([p.freshness, p.stale, p.lastTradeMs, p.freshnessReason]).toEqual(["fresh", false, lastTrade, null]);
  });
  it("stale: successful response with an old last trade => stale=true, last trade still reported", async () => {
    stub(); vi.setSystemTime(lastTrade + 3 * 3600_000);
    const j = await (await handleToken(tokenReq(), GLDX)).json();
    for (const p of j.pools) expect([p.freshness, p.stale, p.lastTradeMs]).toEqual(["stale", true, lastTrade]);
  });
  it("stale: successful response with NO trades => stale (evaluated), no fabricated timestamp", async () => {
    stub({ trades: "empty" });
    const j = await (await handleToken(tokenReq(), GLDX)).json();
    for (const p of j.pools) expect([p.freshness, p.stale, p.lastTradeMs, p.freshnessReason]).toEqual(["stale", true, null, "no_trades_in_window"]);
  });
  const outages: [string, Mode["trades"], string][] = [
    ["HTTP 500", "500", "upstream_error"], ["HTTP 429", "429", "rate_limited"], ["network error / timeout", "throw", "timeout"],
    ["non-JSON body", "badjson", "invalid_response"], ["unexpected JSON shape", "malformed", "invalid_response"],
    ["unparseable timestamps", "badts", "invalid_response"],
  ];
  for (const [name, mode, reason] of outages) {
    it(`unknown: trades ${name} => stale=null, freshness=unknown (${reason}); pools still returned; nothing fabricated`, async () => {
      stub({ trades: mode });
      const res = await handleToken(tokenReq(), GLDX);
      expect(res.status).toBe(200);
      const j = await res.json();
      expect(j.pools.length).toBeGreaterThan(0);
      for (const p of j.pools) expect([p.freshness, p.stale, p.lastTradeMs, p.freshnessReason]).toEqual(["unknown", null, null, reason]);
    });
  }
  it("quote: trades outage => unverified with freshness_unknown, NOT stale_pool; status exposed", async () => {
    stub({ trades: "500" });
    const j = await (await handleQuote(post(quoteBody))).json();
    expect(j.evaluation.state).toBe("unverified");
    expect(j.evaluation.reasons).toContain("freshness_unknown");
    expect(j.evaluation.reasons).not.toContain("stale_pool");
    expect([j.freshness.buyStatus, j.freshness.sellStatus]).toEqual(["unknown", "unknown"]);
    expect([j.freshness.buyLastTradeMs, j.freshness.sellLastTradeMs]).toEqual([null, null]);
  });
  it("quote: genuinely old trade => stale_pool, NOT freshness_unknown", async () => {
    stub(); vi.setSystemTime(lastTrade + 3 * 3600_000);
    const j = await (await handleQuote(post(quoteBody))).json();
    expect(j.evaluation.reasons).toContain("stale_pool");
    expect(j.evaluation.reasons).not.toContain("freshness_unknown");
    expect([j.freshness.buyStatus, j.freshness.sellStatus]).toEqual(["stale", "stale"]);
  });
  it("quote: healthy freshness keeps the existing result and exposes status=fresh", async () => {
    stub();
    const j = await (await handleQuote(post(quoteBody))).json();
    expect(j.evaluation.state).toBe("not_profitable");
    expect([j.freshness.buyStatus, j.freshness.sellStatus]).toEqual(["fresh", "fresh"]);
    expect(j.freshness.buyLastTradeMs).toBe(lastTrade);
  });
  it("evaluateTwoLeg: unknown freshness can never yield verified_positive", () => {
    const nr = { ok: false, kind: "no_route", message: "x" } as const;
    const e = evaluateTwoLeg({ inputRaw: 1n, buy: nr, sell: nr, networkCost: null, buyFreshnessUnknown: true });
    expect(e.state).toBe("unverified");
    expect(e.reasons).toContain("freshness_unknown");
  });
  it("a failed trades request is not cached as 'no trades' (next request recovers)", async () => {
    stub({ trades: "500" });
    await handleToken(tokenReq(), GLDX);
    stub();
    const j = await (await handleToken(tokenReq(), GLDX)).json();
    expect(j.pools[0].freshness).toBe("fresh");
  });
});

describe("#4 scan: complete / partial / failed, nothing silently hidden", () => {
  const issues = (j: { issues: { stage: string; code: string; mint?: string; count?: number }[] }) => j.issues;
  it("complete: healthy scan keeps every existing field and adds status/issues/counts", async () => {
    stub();
    const res = await handleScan(scanReq());
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(Object.keys(j)).toEqual(expect.arrayContaining(["groups", "symbols", "scannedTokens", "mode", "fetchedAt", "status", "issues", "succeededTokens", "failedTokens"]));
    expect([j.status, j.issues, j.failedTokens]).toEqual(["complete", [], 0]);
    expect(j.groups.map((g: { mint: string }) => g.mint)).toContain(GLDX);
    expect(j.succeededTokens).toBe(j.scannedTokens);
  });
  it("partial: one token's pool lookup fails => other results preserved, failure names the mint", async () => {
    stub({ pools: { [OTHER1]: "500" } });
    const res = await handleScan(scanReq());
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.status).toBe("partial");
    expect(j.groups.map((g: { mint: string }) => g.mint)).toContain(GLDX);
    expect(issues(j)).toContainEqual({ stage: "pools", code: "upstream_error", mint: OTHER1 });
    expect(j.failedTokens).toBe(1);
    expect(j.groups.some((g: { mint: string }) => g.mint === OTHER1)).toBe(false); // failed token is absent, not invented
  });
  it("partial: metadata failure => groups kept, symbols empty (not guessed), issue reported", async () => {
    stub({ meta: "500" });
    const j = await (await handleScan(scanReq())).json();
    expect(j.status).toBe("partial");
    expect(j.groups.length).toBeGreaterThan(0);
    expect(j.symbols).toEqual({});
    expect(issues(j)).toContainEqual({ stage: "metadata", code: "upstream_error" });
  });
  it("partial: discovery page 2 fails => partial with a discovery issue", async () => {
    stub({ topPage: { 2: "500" } });
    const j = await (await handleScan(scanReq())).json();
    expect(j.status).toBe("partial");
    expect(issues(j)).toContainEqual({ stage: "discovery", code: "upstream_error" });
    expect(j.groups.length).toBeGreaterThan(0);
  });
  it("partial: pool rows CoinGecko returned without required relationships are counted, not silently dropped", async () => {
    stub({ dropRelationships: true });
    const j = await (await handleScan(scanReq())).json();
    expect(j.status).toBe("partial");
    expect(issues(j).some((i) => i.stage === "pools" && i.code === "incomplete_pool_data" && (i.count ?? 0) > 0)).toBe(true);
  });
  it("failed: every token lookup fails => HTTP 502, status failed, issues listed, no groups", async () => {
    stub({ pools: { [GLDX]: "500", [OTHER1]: "500", [OTHER2]: "500" } });
    const res = await handleScan(scanReq());
    expect(res.status).toBe(502);
    const j = await res.json();
    expect(j.error).toBe("upstream_error");
    expect(j.status).toBe("failed");
    expect(j.groups ?? []).toEqual([]);
    expect(issues(j).filter((i) => i.stage === "pools").length).toBe(3);
  });
  it("failed: all token lookups rate limited => 503 upstream_rate_limited with retry-after", async () => {
    stub({ pools: { [GLDX]: "429", [OTHER1]: "429", [OTHER2]: "429" } });
    const res = await handleScan(scanReq());
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("10");
    expect((await res.json()).error).toBe("upstream_rate_limited");
  });
  it("failed: discovery fails entirely => 502 failed with a discovery issue", async () => {
    stub({ topPage: { 1: "throw", 2: "throw" } });
    const res = await handleScan(scanReq());
    expect(res.status).toBe(502);
    const j = await res.json();
    expect([j.status, issues(j)[0].stage, issues(j)[0].code]).toEqual(["failed", "discovery", "timeout"]);
  });
  it("failed: missing server key => 503 service_not_configured, status failed (was: silently empty)", async () => {
    stub(); vi.stubEnv("COINGECKO_PRO_API_KEY", "");
    const res = await handleScan(scanReq());
    expect(res.status).toBe(503);
    const j = await res.json();
    expect([j.error, j.status]).toEqual(["service_not_configured", "failed"]);
  });
  it("rwa: one category fails => partial with rwa_list issue; successful categories kept; partial list is not cached", async () => {
    stub({ rwaCats: { "tokenized-stock": "500" } });
    const j = await (await handleScan(scanReq("mode=rwa&limit=16"))).json();
    expect(j.status).toBe("partial");
    expect(issues(j)).toContainEqual({ stage: "rwa_list", code: "upstream_error" });
    expect(j.groups.map((g: { mint: string }) => g.mint)).toContain(GLDX);
    stub(); // category recovers: the incomplete list must not have been cached for an hour
    const j2 = await (await handleScan(scanReq("mode=rwa&limit=16"))).json();
    expect(j2.status).toBe("complete");
  });
  it("rwa: coin list unavailable => failed (502), no fabricated token list", async () => {
    stub({ rwaList: "500" });
    const res = await handleScan(scanReq("mode=rwa"));
    expect(res.status).toBe(502);
    expect((await res.json()).status).toBe("failed");
  });
  it("rwa: every category fails => failed", async () => {
    const all = Object.fromEntries(["xstocks-ecosystem", "ondo-tokenized-assets", "tokenized-stock", "tokenized-gold", "real-world-assets-rwa", "tokenized-treasuries", "tokenized-exchange-traded-funds-etfs", "tokenized-commodities"].map((c) => [c, "500" as Fail]));
    stub({ rwaCats: all });
    const res = await handleScan(scanReq("mode=rwa"));
    expect(res.status).toBe(502);
    expect((await res.json()).status).toBe("failed");
  });
  it("error responses never echo upstream bodies, URLs or keys", async () => {
    stub({ pools: { [GLDX]: "500", [OTHER1]: "500", [OTHER2]: "500" } });
    const j = await (await handleScan(scanReq())).json();
    delete j.attribution; // public attribution links are intentional
    expect(JSON.stringify(j)).not.toMatch(/CG-TEST|pro-api|https?:|fetch failed/i);
  });
});
