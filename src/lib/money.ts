/** Exact integer helpers. No floating point is used for token or USDC amounts. */

const DEC_RE = /^\d+(\.\d+)?$/;

export function toRaw(decimal: string, decimals: number): bigint {
  if (!DEC_RE.test(decimal)) throw new Error("invalid decimal amount");
  const [i, f = ""] = decimal.split(".");
  if (f.length > decimals) throw new Error("too many decimal places");
  return BigInt(i + f.padEnd(decimals, "0"));
}

export function fromRaw(raw: bigint, decimals: number, maxFrac = decimals): string {
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const s = abs.toString().padStart(decimals + 1, "0");
  const i = s.slice(0, s.length - decimals);
  const f = s.slice(s.length - decimals).slice(0, maxFrac).replace(/0+$/, "");
  return (neg ? "-" : "") + i + (f ? "." + f : "");
}

/** Basis points of numerator/denominator, as a number rounded to 0.1 bps. */
export function bpsOf(numerator: bigint, denominator: bigint): number {
  if (denominator === 0n) return 0;
  return Number((numerator * 100000n) / denominator) / 10;
}

export function parseBigInt(v: unknown): bigint | null {
  if (typeof v !== "string" || !/^\d+$/.test(v)) return null;
  return BigInt(v);
}

/** "57.12" -> micro-USD per SOL as bigint (6 dp, half-up). */
export function priceToMicro(price: string): bigint {
  if (!DEC_RE.test(price)) throw new Error("invalid price");
  const [i, f = ""] = price.split(".");
  const padded = (f + "0000000").slice(0, 7);
  const base = BigInt(i + padded.slice(0, 6));
  return padded[6] >= "5" ? base + 1n : base;
}

export function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}
