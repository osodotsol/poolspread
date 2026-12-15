import { fromRaw } from "./money";

export const short = (a: string, n = 4) => (a.length > n * 2 + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a);
export const usd = (n: number | null | undefined) =>
  n == null ? "–" : n >= 1000 ? "$" + Math.round(n).toLocaleString("en-US") : "$" + n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 2 });
export const rawUsdc = (raw: string | null, frac = 4) => (raw == null ? "–" : (raw.startsWith("-") ? "-$" : "$") + fromRaw(BigInt(raw.replace("-", "")), 6, frac).padEnd(1, "0"));
export const rawToken = (raw: string | null, decimals: number, frac = 6) => (raw == null ? "–" : fromRaw(BigInt(raw), decimals, frac));
export const bps = (n: number | null) => (n == null ? "–" : `${n > 0 ? "+" : ""}${n.toFixed(1)} bps`);
export const ago = (ms: number | null, now = Date.now()) => {
  if (ms == null) return "no trades";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
};
export const REASON_TEXT: Record<string, string> = {
  stale_pool: "Pool has no recent trade", freshness_unknown: "Pool freshness could not be checked (market-data request failed)", no_route: "No route found", insufficient_liquidity: "Insufficient liquidity at this size",
  wrong_amm: "Route is not proven to be this pool", invalid_quote: "Quote failed integrity checks", unsupported_quote_asset: "Pool is not USDC-quoted",
  unsupported_dex: "DEX cannot be quoted through Jupiter /build", rate_limited: "Jupiter rate limit reached, retry shortly", upstream_error: "Upstream error",
};
