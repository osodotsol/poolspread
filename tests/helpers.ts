import fx from "./fixtures/routes.json";
import { classifyRoute } from "@/lib/poolIdentity";
import type { LegQuote, RouteHop } from "@/lib/types";

type Rec = { amm: string; label: string; in: string; out: string; inMint: string; outMint: string; pct: number; bps: number };
export const hop = (h: Rec): RouteHop => ({
  ammKey: h.amm, label: h.label, inputMint: h.inMint, outputMint: h.outMint,
  inAmount: h.in, outAmount: h.out, percent: h.pct, bps: h.bps,
});
export const gldx = fx.gldx;
export const multiHop = fx.nvdaxMultiHop as { pool: string; usdc: string; nvdax: string; route: RouteHop[] };

export function legFrom(rec: typeof gldx.buy, pool: string, inMint: string, outMint: string, dex: string): LegQuote {
  const route = (rec.route as Rec[]).map(hop);
  return {
    inputMint: inMint, outputMint: outMint,
    inAmount: BigInt(rec.inAmount), outAmount: BigInt(rec.outAmount), minOutAmount: BigInt(rec.minOut),
    priceImpactPct: rec.priceImpactPct, route,
    identity: classifyRoute(route, { poolAddress: pool, inputMint: inMint, outputMint: outMint }),
    computeUnitPrice: 1666n, dexLabel: dex, attempts: [], quotedAt: 0,
  };
}
