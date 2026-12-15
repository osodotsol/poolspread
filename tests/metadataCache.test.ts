/**
 * CoinGecko metadata reliability: the 24 h coin-list store, single-flight refresh, stale fallback,
 * timeout vs provider-failure classification, and the guarantee that market data never rides on metadata TTLs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cgPools from "./fixtures/cg_token_pools.json";
import cgMulti from "./fixtures/cg_token_multi.json";
import { clearCache } from "@/lib/cache";
import { _resetRateLimits } from "@/lib/api/http";
import { handleScan, handleToken } from "@/lib/api/handlers";
import { lastGood, BoundedTtlMap } from "@/lib/lastGood";
import {
  COIN_LIST_RETRY_AFTER_FAILURE_MS, COIN_LIST_TIMEOUT_MS, COIN_LIST_TTL_MS, rwaTokensDetailed,
  solanaCoinMints, tokenIdentities, tokenPools,
} from "@/lib/coingecko";

const GLDX = "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re";
const OTHER1 = "AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P";
const T0 = Date.parse("2026-12-15T12:00:00Z");
const H = 3_600_000;

type ListMode = "ok" | "http500" | "fetchTimeout" | "bodyTimeout" | "badjson" | "empty" | "deferred";
interface Stub { list: ListMode; calls: Record<string, number>; release?: () => void; timeouts: number[] }
const COINS = [{ id: "gold-x", platforms: { solana: GLDX } }, { id: "other-1", platforms: { solana: OTHER1 } }, { id: "eth-only", platforms: { ethereum: "0xabc" } }];

/** Response whose body read fails the way an aborted/timed-out fetch does. */
function abortedBody(): Response {
  const body = new ReadableStream({ start(c) { c.error(new DOMException("The operation timed out.", "TimeoutError")); } });
  return new Response(body, { status: 200 });
}

function stub(s: Stub) {
  const realTimeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => { s.timeouts.push(ms); return realTimeout(ms); });
  vi.stubGlobal("fetch", async (url: string) => {
    const u = new URL(url); const p = u.pathname;
    const key = p.endsWith("/coins/list") ? "list" : p.endsWith("/coins/markets") ? "markets" : p.includes("/tokens/multi/") ? "multi" : /\/tokens\/[^/]+\/pools/.test(p) ? "pools" : /\/trades$/.test(p) ? "trades" : "other";
    s.calls[key] = (s.calls[key] ?? 0) + 1;
    if (key === "list") {
      switch (s.list) {
        case "http500": return new Response("{}", { status: 500 });
        case "fetchTimeout": throw new DOMException("The operation timed out.", "TimeoutError");
        case "bodyTimeout": return abortedBody();
        case "badjson": return new Response("<html>", { status: 200 });
        case "empty": return new Response("[]");
        case "deferred": await new Promise<void>((r) => (s.release = r)); return new Response(JSON.stringify(COINS));
        default: return new Response(JSON.stringify(COINS));
      }
    }
    if (key === "markets") {
      const cat = u.searchParams.get("category");
      return new Response(JSON.stringify(cat === "tokenized-gold" ? [{ id: "gold-x", symbol: "gldx", name: "Gold xStock", total_volume: 5 }] : []));
    }
    if (key === "multi") return new Response(JSON.stringify(cgMulti.body));
    if (key === "pools") return new Response(JSON.stringify(cgPools.body));
    if (key === "trades") return new Response(JSON.stringify({ data: [] }));
    return new Response("{}", { status: 404 });
  });
}
const newStub = (list: ListMode = "ok"): Stub => ({ list, calls: {}, timeouts: [] });
const scanRwa = async () => { const r = await handleScan(new Request("http://x/api/scan?mode=rwa&limit=16")); return { status: r.status, j: await r.json() }; };

beforeEach(() => {
  clearCache(); _resetRateLimits();
  vi.stubEnv("COINGECKO_PRO_API_KEY", "CG-TEST");
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("last-good store (unit)", () => {
  const mk = (load: () => Promise<number>) => lastGood<number>({ ttlMs: 1000, retryAfterFailureMs: 500, load, classify: (e) => (e as Error).message });

  it("first successful download is fresh; a second read within the TTL is a cache hit", async () => {
    const load = vi.fn(async () => 7);
    const s = mk(load);
    expect(await s.get()).toEqual({ value: 7, source: "fresh", fetchedAt: T0 });
    vi.setSystemTime(T0 + 999);
    expect(await s.get()).toEqual({ value: 7, source: "cached", fetchedAt: T0 });
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("expired copy is refreshed", async () => {
    let n = 0; const s = mk(async () => ++n);
    await s.get(); vi.setSystemTime(T0 + 1000);
    expect(await s.get()).toEqual({ value: 2, source: "fresh", fetchedAt: T0 + 1000 });
  });
  it("failed refresh keeps the last good value, labelled stale with the reason and its real age", async () => {
    let fail = false; const load = vi.fn(async () => { if (fail) throw new Error("timeout"); return 1; });
    const s = mk(load);
    await s.get(); fail = true; vi.setSystemTime(T0 + 5000);
    expect(await s.get()).toEqual({ value: 1, source: "stale", fetchedAt: T0, refreshError: "timeout" });
    // within the back-off window: served stale without another download
    vi.setSystemTime(T0 + 5400);
    expect(await s.get()).toMatchObject({ source: "stale", refreshError: "timeout" });
    expect(load).toHaveBeenCalledTimes(2);
    // after the window it tries again, and recovers
    fail = false; vi.setSystemTime(T0 + 5600);
    expect(await s.get()).toEqual({ value: 1, source: "fresh", fetchedAt: T0 + 5600 });
  });
  it("failed first download has nothing to fall back to: it throws and caches nothing", async () => {
    let fail = true; const s = mk(async () => { if (fail) throw new Error("upstream_error"); return 3; });
    await expect(s.get()).rejects.toThrow("upstream_error");
    fail = false;
    expect(await s.get()).toMatchObject({ value: 3, source: "fresh" }); // no back-off without a copy: retried at once
  });
  it("concurrent readers share one refresh", async () => {
    let release!: (v: number) => void;
    const load = vi.fn(() => new Promise<number>((r) => (release = r)));
    const s = mk(load);
    const all = Promise.all([s.get(), s.get(), s.get()]);
    release(9);
    const r = await all;
    expect(load).toHaveBeenCalledTimes(1);
    expect(r.map((x) => x.value)).toEqual([9, 9, 9]);
  });
  it("bounded per-token map evicts the least recently used entry and expires by TTL", () => {
    const m = new BoundedTtlMap<number>(2, 1000);
    m.set("a", 1); m.set("b", 2); m.get("a"); m.set("c", 3);
    expect([m.get("a"), m.get("b"), m.get("c"), m.size]).toEqual([1, undefined, 3, 2]);
    vi.setSystemTime(T0 + 1000);
    expect(m.get("a")).toBeUndefined();
  });
});

describe("CoinGecko coin list (through the real scan path)", () => {
  it("uses a 45 s timeout for the coin list and 15 s for everything else", async () => {
    const s = newStub(); stub(s);
    await scanRwa();
    expect(COIN_LIST_TIMEOUT_MS).toBe(45_000);
    expect(s.timeouts.filter((t) => t === 45_000)).toHaveLength(1);
    expect(s.timeouts.filter((t) => t !== 45_000 && t !== 15_000)).toEqual([]);
  });
  it("first download: fresh; within 24 h: cached and not downloaded again", async () => {
    const s = newStub(); stub(s);
    const a = await scanRwa();
    expect([a.status, a.j.metadata.coinList.source, a.j.metadata.coinList.fetchedAt]).toEqual([200, "fresh", T0]);

    vi.setSystemTime(T0 + 23 * H);
    const b = await scanRwa();
    expect([b.j.metadata.coinList.source, b.j.metadata.coinList.fetchedAt]).toEqual(["cached", T0]);
    expect(s.calls.list).toBe(1);
  });
  it("after 24 h the list is downloaded again", async () => {
    const s = newStub(); stub(s);
    await scanRwa();
    vi.setSystemTime(T0 + COIN_LIST_TTL_MS);
    const b = await scanRwa();
    expect([b.j.metadata.coinList.source, b.j.metadata.coinList.fetchedAt, s.calls.list]).toEqual(["fresh", T0 + COIN_LIST_TTL_MS, 2]);
  });
  it("failed refresh: previous list served as stale with the reason; scan still succeeds; prices/pools still live", async () => {
    const s = newStub(); stub(s);
    await scanRwa();
    s.list = "bodyTimeout";
    vi.setSystemTime(T0 + COIN_LIST_TTL_MS + 1);
    const poolCallsBefore = s.calls.pools;
    const b = await scanRwa();
    expect(b.status).toBe(200);
    expect(b.j.metadata.coinList).toEqual({ source: "stale", fetchedAt: T0, refreshError: "timeout" });
    expect(b.j.groups.length).toBeGreaterThan(0);
    expect(s.calls.pools).toBeGreaterThan(poolCallsBefore); // pool data was fetched again, not reused from 24 h ago
    // back-off: the next scan does not download the list again but still reports stale
    vi.setSystemTime(T0 + COIN_LIST_TTL_MS + COIN_LIST_RETRY_AFTER_FAILURE_MS - 1);
    const c = await scanRwa();
    expect([c.j.metadata.coinList.source, s.calls.list]).toEqual(["stale", 2]);
  });
  it("failed first download with no copy: scan fails (no empty success), with the right code", async () => {
    const cases: [ListMode, string][] = [["fetchTimeout", "timeout"], ["bodyTimeout", "timeout"], ["http500", "upstream_error"], ["badjson", "invalid_response"], ["empty", "invalid_response"]];
    for (const [mode, code] of cases) {
      clearCache(); const s = newStub(mode); stub(s);
      const r = await scanRwa();
      expect([mode, r.status, r.j.status, r.j.groups.length, r.j.issues[0]]).toEqual([mode, 502, "failed", 0, { stage: "rwa_list", code }]);
      vi.restoreAllMocks();
    }
  });
  it("an empty list never replaces a good copy", async () => {
    const s = newStub(); stub(s);
    await scanRwa(); s.list = "empty";
    vi.setSystemTime(T0 + COIN_LIST_TTL_MS);
    const b = await scanRwa();
    expect(b.j.metadata.coinList).toEqual({ source: "stale", fetchedAt: T0, refreshError: "invalid_response" });
    expect(b.j.groups.map((g: { mint: string }) => g.mint)).toContain(GLDX);
  });
  it("concurrent scans share one coin-list download", async () => {
    const s = newStub("deferred"); stub(s);
    const p = Promise.all([solanaCoinMints.get(), solanaCoinMints.get(), rwaTokensDetailed()]);
    await vi.waitFor(() => expect(s.release).toBeTypeOf("function"));
    s.release!();
    await p;
    expect(s.calls.list).toBe(1);
  });
});

describe("market data never rides on metadata caches", () => {
  it("token price comes with its own timestamp and is re-fetched after 30 s (not kept for the identity TTL)", async () => {
    const s = newStub(); stub(s);
    const a = await (await handleToken(new Request("http://x/api/token/" + GLDX), GLDX)).json();
    expect(a.meta.priceFetchedAt).toBe(T0);
    vi.setSystemTime(T0 + 31_000);
    const b = await (await handleToken(new Request("http://x/api/token/" + GLDX), GLDX)).json();
    expect(b.meta.priceFetchedAt).toBe(T0 + 31_000);
    expect(s.calls.multi).toBe(2);
  });
  it("scan identity cache holds names/logos only: no prices, and pools are re-fetched after 30 s", async () => {
    const s = newStub(); stub(s);
    const ids = await tokenIdentities([GLDX]);
    expect(ids.items[0]).not.toHaveProperty("priceUsd");
    const again = await tokenIdentities([GLDX]);
    expect([again.fromCache, again.fetched, s.calls.multi]).toEqual([1, 0, 1]);
    await tokenPools(GLDX); vi.setSystemTime(T0 + 31_000); await tokenPools(GLDX);
    expect(s.calls.pools).toBe(2);
  });
  it("a stale coin list does not mark pools stale or change scan status", async () => {
    const s = newStub(); stub(s);
    const a = await scanRwa();
    s.list = "http500"; vi.setSystemTime(T0 + COIN_LIST_TTL_MS);
    const b = await scanRwa();
    expect(b.j.metadata.coinList.source).toBe("stale");
    expect(b.j.status).toBe(a.j.status);
  });
});
