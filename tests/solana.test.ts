import { describe, expect, it, vi } from "vitest";
import fx from "./fixtures/solana_mints.json";
import { holderConcentration, inspectMint, parseMint } from "@/lib/solana";

const m = (k: keyof typeof fx.mints) => {
  const x = fx.mints[k];
  return parseMint(x.mint, x.owner!, Buffer.from(x.dataB64!, "base64"));
};
const ids = (r: ReturnType<typeof m>) => r.findings.map((f) => f.id);

describe("mint inspection (recorded mainnet accounts)", () => {
  it("legacy SPL mint with authorities (USDC): reported neutrally, no extensions", () => {
    const r = m("usdc");
    expect(r.program).toBe("spl-token");
    expect(r.decimals).toBe(6);
    expect(r.mintAuthority).toBeTruthy();
    expect(r.freezeAuthority).toBeTruthy();
    expect(r.extensions).toEqual([]);
    expect(r.findings.find((f) => f.id === "freeze_authority")!.level).toBe("notice");
  });
  it("legacy SPL mint with revoked authorities (TRUMP)", () => {
    const r = m("trump");
    expect(r.mintAuthority).toBeNull();
    expect(r.freezeAuthority).toBeNull();
    expect(r.findings.find((f) => f.id === "mint_authority")!.level).toBe("info");
  });
  it("Token-2022 xStock exposes its extensions and issuer controls", () => {
    const r = m("gldx");
    expect(r.program).toBe("token-2022");
    expect(r.decimals).toBe(8);
    expect(r.extensions).toEqual(expect.arrayContaining(["PermanentDelegate", "DefaultAccountState", "PausableConfig", "TransferHook", "ScaledUiAmountConfig"]));
    expect(ids(r)).toEqual(expect.arrayContaining(["permanent_delegate", "pausable", "scaled_ui_amount", "transfer_hook"]));
    // recorded state: hook program unset and default account state not frozen => reported as inactive, not as active controls
    expect(r.findings.find((f) => f.id === "transfer_hook")!.level).toBe("info");
    expect(ids(r)).not.toContain("default_frozen");
    expect(BigInt(r.supplyRaw) > 0n).toBe(true);
  });
  it("never labels issuer permissions malicious/scam", () => {
    for (const k of ["usdc", "trump", "gldx", "tslax"] as const) {
      const text = JSON.stringify(m(k).findings).toLowerCase();
      for (const w of ["malicious", "scam", "rug", "honeypot", "fraud"]) expect(text).not.toMatch(new RegExp("\\b" + w + "\\b"));
    }
    expect(m("gldx").findings.find((f) => f.id === "permanent_delegate")!.detail).toContain("not evidence of misconduct");
  });
  it("rejects accounts that are not token mints", () => {
    expect(() => parseMint(fx.mints.usdc.mint, "11111111111111111111111111111111", Buffer.alloc(82))).toThrow(/not an SPL/);
  });
});

describe("holder concentration math (synthetic inputs: arithmetic only, not market data)", () => {
  const largest = [
    { address: "a", amount: "400" }, { address: "b", amount: "200" }, { address: "c", amount: "100" },
    { address: "d", amount: "100" }, { address: "e", amount: "50" }, { address: "f", amount: "50" },
  ];
  it("computes top-N shares in bps of total supply", () => {
    const h = holderConcentration(largest, 1000n)!;
    expect(h.top1Bps).toBe(4000);
    expect(h.top5Bps).toBe(8500);
    expect(h.top10Bps).toBe(9000);
  });
  it("marks program-controlled accounts and warns they are accounts, not people", () => {
    const h = holderConcentration(largest, 1000n, { a: true, b: false })!;
    expect(h.rows[0].programControlled).toBe(true);
    expect(h.rows[1].programControlled).toBe(false);
    expect(h.rows[2].programControlled).toBeNull();
    expect(h.note).toMatch(/not people/);
  });
  it("zero supply gives null instead of dividing by zero", () => {
    expect(holderConcentration(largest, 0n)).toBeNull();
  });
});

describe("RPC failure handling", () => {
  it("returns the mint report with a clear note when getTokenLargestAccounts is rate limited (recorded public-RPC behaviour)", async () => {
    const x = fx.mints.trump;
    const conn = {
      getAccountInfo: vi.fn(async () => ({ owner: { toBase58: () => x.owner }, data: Buffer.from(x.dataB64!, "base64") })),
      getTokenLargestAccounts: vi.fn(async () => { throw new Error("429 Too many requests for a specific RPC call"); }),
    };
    const r = await inspectMint("6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", conn as never);
    expect(r.holders).toBeNull();
    expect(r.holdersUnavailable).toMatch(/SOLANA_RPC_URL/);
    expect(r.decimals).toBe(6);
  });
});
