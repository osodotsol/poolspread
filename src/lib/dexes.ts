/**
 * CoinGecko/GeckoTerminal dex id -> Jupiter /build `dexes` label (case sensitive,
 * from GET /swap/v2/program-id-to-label). Only mappings verified live are listed;
 * anything else is "not quotable" and the UI says so rather than guessing.
 * ZeroFi/HumidiFi are intentionally absent: /build returned "No routes found" for them.
 */
export const JUPITER_DEX_LABEL: Record<string, string> = {
  "raydium-clmm": "Raydium CLMM",
  orca: "Whirlpool",
  meteora: "Meteora DLMM",
  byreal: "Byreal",
  pumpswap: "Pump.fun Amm",
  "meteora-damm-v2": "Meteora DAMM v2",
  hadron: "Hadron",
  raydium: "Raydium",
};
export const jupiterLabel = (dexId: string): string | null => JUPITER_DEX_LABEL[dexId] ?? null;
