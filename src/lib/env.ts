/** Server-only configuration. Never import this from a client component. */
export interface ServerEnv {
  coingeckoKey: string | null;
  jupiterKey: string | null;
  jupiterRps: number;
  solanaRpcUrl: string;
  /** Optional directory (a mounted volume) where METADATA-only caches may be saved across restarts. Unset = memory only. */
  dataDir: string | null;
  /** Which proxy's client-IP headers to believe. "vercel" is auto-selected on Vercel (VERCEL=1); everywhere else headers are ignored. */
  trustedProxy: "vercel" | "railway" | "none";
}

export function readEnv(src: Record<string, string | undefined> = process.env): ServerEnv {
  const rps = Number(src.JUPITER_RPS);
  return {
    coingeckoKey: src.COINGECKO_PRO_API_KEY?.trim() || null,
    jupiterKey: src.JUPITER_API_KEY?.trim() || null,
    // keyless = 0.5 RPS (docs). A key only raises the limit if the user states the plan RPS.
    jupiterRps: Number.isFinite(rps) && rps > 0 ? rps : 0.5,
    dataDir: src.DATA_DIR?.trim() || null,
    solanaRpcUrl: src.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com",
    trustedProxy: trustedProxyOf(src),
  };
}

/** "railway" is never auto-detected: set TRUSTED_PROXY=railway explicitly. It trusts only X-Real-IP (the edge overwrites it). "vercel" is auto-selected on Vercel. */
function trustedProxyOf(src: Record<string, string | undefined>): ServerEnv["trustedProxy"] {
  const v = src.TRUSTED_PROXY?.trim();
  if (v === "railway") return "railway";
  if (v === "vercel" || (src.VERCEL === "1" && v !== "none")) return "vercel";
  return "none";
}
