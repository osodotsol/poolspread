import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { clientKey } from "@/lib/api/http";
import { readEnv } from "@/lib/env";

const req = (h: Record<string, string>) => new Request("http://x/api", { headers: h });

describe("client identification", () => {
  it("ignores every forwarding header unless a trusted proxy is configured (spoofing yields one shared bucket)", () => {
    const a = clientKey(req({ "x-forwarded-for": "1.1.1.1" }), "none");
    const b = clientKey(req({ "x-forwarded-for": "2.2.2.2", "x-real-ip": "3.3.3.3", "x-vercel-forwarded-for": "4.4.4.4" }), "none");
    expect(a).toBe("direct");
    expect(b).toBe("direct");
  });
  it("on Vercel prefers the edge-set headers and takes only the first valid IP", () => {
    expect(clientKey(req({ "x-vercel-forwarded-for": "8.8.8.8", "x-forwarded-for": "6.6.6.6" }), "vercel")).toBe("8.8.8.8");
    expect(clientKey(req({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }), "vercel")).toBe("9.9.9.9");
    expect(clientKey(req({ "x-forwarded-for": "2001:db8::1" }), "vercel")).toBe("2001:db8::1");
  });
  it("rejects garbage values instead of using them as bucket keys", () => {
    expect(clientKey(req({ "x-forwarded-for": "not-an-ip" }), "vercel")).toBe("unknown");
    expect(clientKey(req({ "x-forwarded-for": "a".repeat(5000) }), "vercel")).toBe("unknown");
    expect(clientKey(req({}), "vercel")).toBe("unknown");
  });
  it("trusted proxy selection: automatic on Vercel, opt-in elsewhere, opt-out available", () => {
    expect(readEnv({}).trustedProxy).toBe("none");
    expect(readEnv({ VERCEL: "1" }).trustedProxy).toBe("vercel");
    expect(readEnv({ VERCEL: "1", TRUSTED_PROXY: "none" }).trustedProxy).toBe("none");
    expect(readEnv({ TRUSTED_PROXY: "vercel" }).trustedProxy).toBe("vercel");
  });
});

describe("bigint-buffer replacement (GHSA-3gc7-fjrx-p6mg)", () => {
  // resolve exactly as @solana/buffer-layout-utils does
  const req2 = createRequire(path.join(process.cwd(), "node_modules", "@solana", "buffer-layout-utils", "index.js"));
  const bb = req2("bigint-buffer") as typeof import("../vendor/bigint-buffer");
  it("the dependency tree resolves to the vendored pure-JS build, not the vulnerable 1.1.5", () => {
    expect(req2("bigint-buffer/package.json").version).toBe("1.1.5-poolspread.1");
  });
  it("round-trips u64 values exactly, including max and beyond 2^53", () => {
    for (const v of [0n, 1n, 2n ** 53n + 1n, 2n ** 64n - 1n]) {
      expect(bb.toBigIntLE(bb.toBufferLE(v, 8))).toBe(v);
      expect(bb.toBigIntBE(bb.toBufferBE(v, 8))).toBe(v);
    }
    expect([...bb.toBufferLE(0x0102n, 4)]).toEqual([2, 1, 0, 0]);
  });
  it("rejects non-buffer / negative input and never writes past the requested width", () => {
    expect(() => bb.toBigIntLE({ length: 1e9 } as never)).toThrow();
    expect(() => bb.toBufferLE(-1n, 8)).toThrow();
    expect(bb.toBufferLE(2n ** 70n + 5n, 8).length).toBe(8);
    expect(bb.toBufferLE(5n, 0).length).toBe(0);
  });
});
