import type { IdentityResult, RouteHop } from "./types";

const DYNAMIC_SWAP_PREFIX = "DynamicSwap";

/**
 * Strict pool identity check.
 * `dexes` only restricts the DEX label, never the pool, so a quote is
 * "pool-exact" ONLY when the route is a single 100% hop whose ammKey equals the
 * CoinGecko pool address and whose mints match the requested direction.
 */
export function classifyRoute(
  route: RouteHop[],
  expected: { poolAddress: string; inputMint: string; outputMint: string },
): IdentityResult {
  if (!Array.isArray(route) || route.length === 0) {
    return { status: "unverified", expectedPoolShareBps: 0, hops: 0, reasons: ["empty routePlan"] };
  }
  const reasons: string[] = [];
  const touching = route.filter((h) => h.ammKey === expected.poolAddress);
  const firstHopIn = route.filter((h) => h.inputMint === expected.inputMint);
  const shareBps = touching.reduce((s, h) => (h.inputMint === expected.inputMint ? s + h.bps : s), 0);

  if (route.length !== 1) reasons.push(`route has ${route.length} hops (pool-exact requires exactly 1)`);
  const hop = route[0];
  if (route.some((h) => h.ammKey.startsWith(DYNAMIC_SWAP_PREFIX) || (h.candidateSwaps?.length ?? 0) > 0))
    reasons.push("route contains a Dynamic Swap (JIT) step; venue chosen on-chain");
  if (hop.percent !== 100 || hop.bps !== 10000) reasons.push(`single hop carries ${hop.percent}% of the swap`);
  if (hop.ammKey !== expected.poolAddress)
    reasons.push(
      touching.length
        ? `expected pool carries only ${shareBps / 100}% of the route`
        : `ammKey ${hop.ammKey} is not the expected pool ${expected.poolAddress}`,
    );
  if (hop.inputMint !== expected.inputMint || hop.outputMint !== expected.outputMint)
    reasons.push("hop mints do not match the requested direction");

  if (reasons.length === 0)
    return { status: "pool-exact", expectedPoolShareBps: 10000, hops: 1, reasons: [] };
  // DEX-restricted: there is a route, but it is not proven to be this pool only.
  void firstHopIn;
  return { status: "dex-restricted", expectedPoolShareBps: Math.min(shareBps, 10000), hops: route.length, reasons };
}
