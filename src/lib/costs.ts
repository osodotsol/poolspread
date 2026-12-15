import { ceilDiv, priceToMicro } from "./money";
import type { NetworkCost } from "./types";

export const BASE_FEE_LAMPORTS_PER_SIGNATURE = 5000n;
/** Compute units assumed per leg. NOT simulated: a stated assumption. */
export const ASSUMED_CU_PER_LEG = 400_000n;

/**
 * Separately-estimated network cost for N single-signature transactions.
 * Pool fees are NOT part of this: they are already inside the quote outputs.
 * ATA rent is excluded (refundable, one-time) and disclosed as an assumption.
 */
export function estimateNetworkCost(args: {
  legs: number;
  computeUnitPrices: (bigint | null)[];
  solUsd: string;
  assumedCuPerLeg?: bigint;
}): NetworkCost {
  const cu = args.assumedCuPerLeg ?? ASSUMED_CU_PER_LEG;
  const solMicro = priceToMicro(args.solUsd);
  if (solMicro <= 0n) throw new Error("SOL price must be positive"); // a zero price would silently zero the network cost
  let lamports = 0n;
  for (let i = 0; i < args.legs; i++) {
    const price = args.computeUnitPrices[i] ?? 0n; // µlamports per CU
    lamports += BASE_FEE_LAMPORTS_PER_SIGNATURE + ceilDiv(price * cu, 1_000_000n);
  }
  // lamports -> USD micro: lamports * microUsdPerSol / 1e9, rounded up.
  const usdcRaw = ceilDiv(lamports * solMicro, 1_000_000_000n);
  return {
    lamports,
    usdcRaw,
    solUsd: args.solUsd,
    assumptions: [
      `${args.legs} transactions x ${BASE_FEE_LAMPORTS_PER_SIGNATURE} lamports base fee (1 signature each)`,
      `priority fee = Jupiter computeUnitPrice x ${cu} CU assumed per leg (not simulated)`,
      "token-account rent (refundable) excluded; Jito tips, MEV and failed-transaction fees excluded",
    ],
  };
}
