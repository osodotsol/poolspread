import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { clientKey } from "@/lib/api/http";
import { readEnv } from "@/lib/env";

vi.mock("@/lib/coingecko", async (orig) => ({
  ...(await orig<typeof import("@/lib/coingecko")>()),
  topPoolsDetailed: vi.fn(),
  tokenPoolsDetailed: vi.fn(),
  tokenIdentities: vi.fn(),
  cgCallsToday: vi.fn(() => 0),
}));
import * as cg from "@/lib/coingecko";
import { scan, SCAN_DEADLINE_MS } from "@/lib/discovery";
import nextConfig from "../next.config";

const req = (h: Record<string, string>) => new Request("http://x/api", { headers: h });
const never = () => new Promise<never>(() => undefined);
const pool = (baseMint: string, address: string, price: number) => ({
  address, baseMint, quoteMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", dexId: "raydium", dexName: "Raydium",
  basePriceUsd: price, reserveUsd: 100_000, volumeUsd: { h24: 5_000 }, txCount: { h24: 10 },
}) as unknown as cg.PoolInfo;

describe("Railway client identification", () => {
  it("trusts only X-Real-IP, never a spoofable X-Forwarded-For", () => {
    expect(clientKey(req({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "6.6.6.6" }), "railway")).toBe("203.0.113.7");
    expect(clientKey(req({ "x-forwarded-for": "6.6.6.6" }), "railway")).toBe("unknown");
    expect(clientKey(req({ "x-real-ip": "not-an-ip" }), "railway")).toBe("unknown");
    expect(clientKey(req({ "x-real-ip": "2001:db8::1" }), "railway")).toBe("2001:db8::1");
  });
  it("is opt-in only: never auto-detected from the platform", () => {
    expect(readEnv({ RAILWAY_ENVIRONMENT: "production" }).trustedProxy).toBe("none");
    expect(readEnv({ TRUSTED_PROXY: "railway" }).trustedProxy).toBe("railway");
    expect(clientKey(req({ "x-real-ip": "203.0.113.7" }), "none")).toBe("direct");
  });
});

describe("scan deadline", () => {
  beforeEach(() => vi.clearAllMocks());
  it("is 240 s", () => expect(SCAN_DEADLINE_MS).toBe(240_000));

  it("a discovery stage that never answers is a FAILED scan with a timeout issue, not an empty success", async () => {
    vi.mocked(cg.topPoolsDetailed).mockImplementation(never);
    const r = await scan("top", 8, { deadlineMs: 40 });
    expect(r.status).toBe("failed");
    expect(r.groups).toEqual([]);
    expect(r.issues.some((i) => i.stage === "discovery" && i.code === "timeout")).toBe(true);
  });

  it("tokens that hang are reported as timeouts and finished tokens are kept (partial result)", async () => {
    const mints = ["A", "H1", "H2", "H3", "H4", "LATE"];
    vi.mocked(cg.topPoolsDetailed).mockImplementation(async (page: number) => ({
      pools: page === 1 ? mints.map((m, i) => pool(m, `x${i}`, 1)).map((p, i) => ({ ...p, volumeUsd: { h24: 1000 - i } })) : [], dropped: 0,
    }) as never);
    vi.mocked(cg.tokenPoolsDetailed).mockImplementation(((m: string) => {
      if (m === "A") return Promise.resolve({ pools: [pool("A", "a1", 1), pool("A", "a2", 1.001)], dropped: 0 });
      return never();
    }) as never);
    vi.mocked(cg.tokenIdentities).mockResolvedValue({ items: [{ address: "A", symbol: "AAA", name: "A", decimals: 6, coingeckoId: null, imageUrl: null }] } as never);

    const r = await scan("top", 8, { deadlineMs: 80 });
    expect(r.status).toBe("partial");
    expect(r.groups.map((g) => g.mint)).toEqual(["A"]);
    const to = r.issues.filter((i) => i.stage === "pools" && i.code === "timeout").map((i) => i.mint).sort();
    expect(to).toEqual(["H1", "H2", "H3", "H4", "LATE"]);
    expect(r.scannedTokens).toBe(6);
    expect(r.succeededTokens).toBe(1);
    expect(r.failedTokens).toBe(5); // every token is accounted for: succeeded + failed = scanned
  });

  it("a token whose turn comes after the budget is spent is not even requested", async () => {
    const mints = ["H1", "H2", "H3", "H4", "LATE"];
    vi.mocked(cg.topPoolsDetailed).mockImplementation(async (page: number) => ({
      pools: page === 1 ? mints.map((m, i) => ({ ...pool(m, `x${i}`, 1), volumeUsd: { h24: 1000 - i } })) : [], dropped: 0,
    }) as never);
    vi.mocked(cg.tokenPoolsDetailed).mockImplementation((() => never()) as never);
    const r = await scan("top", 8, { deadlineMs: 60 });
    expect(r.status).toBe("failed");
    expect(vi.mocked(cg.tokenPoolsDetailed)).toHaveBeenCalledTimes(4); // LATE was skipped, reported as a timeout
    expect(r.issues.filter((i) => i.code === "timeout" && i.stage === "pools")).toHaveLength(5);
  });

  it("with budget left a normal scan is unchanged: complete, no issues", async () => {
    vi.mocked(cg.topPoolsDetailed).mockImplementation(async (page: number) => ({ pools: page === 1 ? [pool("A", "a1", 1)] : [], dropped: 0 }) as never);
    vi.mocked(cg.tokenPoolsDetailed).mockResolvedValue({ pools: [pool("A", "a1", 1), pool("A", "a2", 1.002)], dropped: 0 } as never);
    vi.mocked(cg.tokenIdentities).mockResolvedValue({ items: [{ address: "A", symbol: "AAA", name: "A", decimals: 6, coingeckoId: null, imageUrl: null }] } as never);
    const r = await scan("top", 8);
    expect(r.status).toBe("complete");
    expect(r.issues).toEqual([]);
    expect(r.groups).toHaveLength(1);
  });
});

describe("security headers", () => {
  it("are applied to every route and keep the wallet and logo flows working", async () => {
    const rules = await nextConfig.headers!();
    expect(rules[0].source).toBe("/:path*");
    const h = Object.fromEntries(rules[0].headers.map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBeTruthy();
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=\d+/);
    const csp = h["Content-Security-Policy"];
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self'"); // the browser only ever calls its own origin
    for (const host of ["coin-images.coingecko.com", "assets.coingecko.com", "assets.geckoterminal.com"]) expect(csp).toContain(host);
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

describe("no third-party requests from the browser", () => {
  it("the bundled wallet stylesheet has no external @import (the package's own copy pulls Google Fonts)", () => {
    const css = readFileSync("src/styles/wallet-adapter.css", "utf8");
    expect(css).not.toMatch(/@import/i);
    expect(css).not.toMatch(/https?:\/\//);
  });
});

import { mkdtempSync, readFileSync as rf, writeFileSync as wf } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { lastGood } from "@/lib/lastGood";
import { coinMapPersistence } from "@/lib/persist";

describe("coin list disk persistence (metadata only)", () => {
  const MINT = "So11111111111111111111111111111111111111112";
  const mk = (dir: string, t: { now: number }, load: () => Promise<Map<string, string>>) =>
    lastGood<Map<string, string>>({ ttlMs: 1000, retryAfterFailureMs: 100, load, classify: () => "upstream_error", now: () => t.now, persist: coinMapPersistence(dir) });

  it("is off without DATA_DIR", () => expect(coinMapPersistence(undefined)).toBeUndefined());

  it("a restarted process serves the saved list as CACHED with its original download time, without downloading", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ps-"));
    const t = { now: 10_000 };
    const first = mk(dir, t, async () => new Map([["wrapped-sol", MINT]]));
    expect((await first.get()).source).toBe("fresh");
    // "restart": a brand-new store over the same directory
    t.now = 10_500;
    const load = vi.fn(async () => new Map([["x", MINT]]));
    const second = mk(dir, t, load);
    const r = await second.get();
    expect(r.source).toBe("cached");
    expect(r.fetchedAt).toBe(10_000);
    expect(r.value.get("wrapped-sol")).toBe(MINT);
    expect(load).not.toHaveBeenCalled();
  });

  it("an expired saved list is a stale fallback only when the refresh fails, with the reason (never fresh)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ps-"));
    const t = { now: 10_000 };
    await mk(dir, t, async () => new Map([["wrapped-sol", MINT]])).get();
    t.now = 50_000; // far past the 1 s TTL
    const r = await mk(dir, t, async () => { throw new Error("down"); }).get();
    expect(r.source).toBe("stale");
    expect(r.refreshError).toBe("upstream_error");
    expect(r.fetchedAt).toBe(10_000);
  });

  it("a corrupt, empty or tampered file is ignored and a failed first download is still a failure, not an empty list", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ps-"));
    for (const bad of ["not json{", JSON.stringify({ v: 1, at: 5, entries: [] }), JSON.stringify({ v: 2 }), JSON.stringify({ v: 1, at: 5, entries: [["a", "short"]] })]) {
      wf(path.join(dir, "coin-map-solana.json"), bad);
      const st = mk(dir, { now: 10_000 }, async () => { throw new Error("down"); });
      await expect(st.get()).rejects.toThrow();
    }
    wf(path.join(dir, "coin-map-solana.json"), "x");
    expect(rf(path.join(dir, "coin-map-solana.json"), "utf8")).toBe("x");
  });
});

import { handleScan, POLL_DAILY_CALL_BUDGET } from "@/lib/api/handlers";
describe("automatic refresh quota governor", () => {
  const poll = () => new Request("http://x/api/scan?mode=top&limit=16", { headers: { "x-ps-poll": "1" } });
  it("pauses AUTOMATIC refreshes (only) once the day's CoinGecko budget is spent", async () => {
    vi.mocked(cg.cgCallsToday).mockReturnValue(POLL_DAILY_CALL_BUDGET + 1);
    const paused = await handleScan(poll());
    expect(paused.status).toBe(429);
    expect((await paused.json()).error).toBe("poll_paused");
    // a person's own request is never blocked by it
    vi.mocked(cg.topPoolsDetailed).mockImplementation(never);
    const manual = handleScan(new Request("http://x/api/scan?mode=top&limit=16"));
    const raced = await Promise.race([manual.then(() => "answered"), new Promise((r) => setTimeout(() => r("running"), 100))]);
    expect(raced).toBe("running"); // it went on to scan instead of being refused
  });
  it("lets automatic refreshes through under budget", async () => {
    vi.mocked(cg.cgCallsToday).mockReturnValue(5);
    vi.mocked(cg.topPoolsDetailed).mockImplementation(async () => ({ pools: [], dropped: 0 }) as never);
    // a different limit: the previous test's deliberately hung scan must not be joined by single-flight
    const r = await handleScan(new Request("http://x/api/scan?mode=top&limit=20", { headers: { "x-ps-poll": "1" } }));
    expect(r.status).not.toBe(429);
  });
});
