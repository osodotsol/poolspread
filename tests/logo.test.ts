import { describe, expect, it } from "vitest";
import { logoCandidates, trustedLogo } from "@/components/ui";

describe("token logo sources", () => {
  it("accepts only https CoinGecko image hosts", () => {
    expect(trustedLogo("https://coin-images.coingecko.com/coins/images/55633/large/x.png")).toBeTruthy();
    expect(trustedLogo("https://assets.geckoterminal.com/abc/logo.png")).toBeTruthy();
    expect(trustedLogo("http://coin-images.coingecko.com/coins/images/1/large/x.png")).toBeNull();
    expect(trustedLogo("https://evil.example.com/coins/images/1/large/x.png")).toBeNull();
    expect(trustedLogo("https://coin-images.coingecko.com.evil.example/x.png")).toBeNull();
    expect(trustedLogo("javascript:alert(1)")).toBeNull();
    expect(trustedLogo("not a url")).toBeNull();
    expect(trustedLogo(null)).toBeNull();
  });
  it("treats CoinGecko's 'missing' placeholder as no logo", () => {
    expect(trustedLogo("https://assets.coingecko.com/coins/images/missing_small.png")).toBeNull();
  });
  it("prefers the 50px variant for small avatars and keeps the original as fallback", () => {
    const u = "https://coin-images.coingecko.com/coins/images/55633/large/Ticker_NVDA.png?1";
    expect(logoCandidates(u, 24)).toEqual([u.replace("/large/", "/small/"), u]);
    expect(logoCandidates(u, 44)).toEqual([u]);
    expect(logoCandidates("https://assets.geckoterminal.com/abc/logo.png", 24)).toEqual(["https://assets.geckoterminal.com/abc/logo.png"]);
    expect(logoCandidates(null, 24)).toEqual([]);
  });
});
