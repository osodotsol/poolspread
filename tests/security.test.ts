import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readEnv } from "@/lib/env";

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = walk("src").map((f) => ({ f, text: fs.readFileSync(f, "utf8") }));
const clientFiles = files.filter((x) => /^\s*["']use client["']/.test(x.text));
const SERVER_ONLY = ["@/lib/env", "@/lib/coingecko", "@/lib/jupiter", "@/lib/solana", "@/lib/discovery", "@/lib/quoteService", "@/lib/cache", "@/lib/api/"];

describe("credentials and scope", () => {
  it("has no NEXT_PUBLIC variables anywhere (source, env example)", () => {
    for (const x of files) expect(x.text, x.f).not.toMatch(/NEXT_PUBLIC_/);
    expect(fs.readFileSync(".env.example", "utf8")).not.toMatch(/NEXT_PUBLIC_/);
  });
  it("client components never read process.env or import server-only modules (type-only imports are allowed)", () => {
    expect(clientFiles.length).toBeGreaterThan(3);
    for (const x of clientFiles) {
      expect(x.text, x.f).not.toMatch(/process\.env/);
      for (const m of SERVER_ONLY) {
        const value = new RegExp(`^import (?!type)[^\\n]*from ["']${m.replace(/[/.]/g, "\\$&")}`, "m");
        expect(x.text, `${x.f} imports ${m}`).not.toMatch(value);
      }
    }
  });
  it("contains no hardcoded API keys", () => {
    for (const x of files) {
      expect(x.text, x.f).not.toMatch(/\bCG-[A-Za-z0-9]{16,}/);
      expect(x.text, x.f).not.toMatch(/\bjup_[A-Za-z0-9]{16,}/);
    }
  });
  it("only server modules read secrets", () => {
    const readers = files.filter((x) => /process\.env/.test(x.text)).map((x) => x.f.replace(/\\/g, "/"));
    expect(readers).toEqual(["src/lib/env.ts"]);
  });
  it("MVP scope: no signing, sending, Blink, Memo, or auto-execution code", () => {
    for (const x of files) {
      expect(x.text, x.f).not.toMatch(/signTransaction|signAllTransactions|signMessage|sendTransaction|sendRawTransaction|signAndSend/);
      expect(x.text, x.f).not.toMatch(/@solana\/actions|createPostResponse|MemoProgram|createMemoInstruction/);
      expect(x.text, x.f).not.toMatch(/\/swap\/v2\/execute|\/swap\/v2\/order/);
    }
    const deps = JSON.parse(fs.readFileSync("package.json", "utf8")).dependencies as Record<string, string>;
    expect(Object.keys(deps)).not.toContain("@solana/actions");
  });
  it("route handlers never log request secrets", () => {
    for (const x of files.filter((y) => /src[\\/](lib[\\/]api|app[\\/]api)/.test(y.f))) expect(x.text, x.f).not.toMatch(/console\.(log|info|debug)/);
  });
});

describe("env parsing", () => {
  it("treats blank values as missing and defaults to the documented keyless rate", () => {
    const e = readEnv({ COINGECKO_PRO_API_KEY: " ", JUPITER_API_KEY: "", JUPITER_RPS: "" });
    expect(e.coingeckoKey).toBeNull();
    expect(e.jupiterKey).toBeNull();
    expect(e.jupiterRps).toBe(0.5);
    expect(readEnv({ JUPITER_RPS: "10" }).jupiterRps).toBe(10);
    expect(readEnv({ JUPITER_RPS: "-3" }).jupiterRps).toBe(0.5);
  });
});
