import { usd } from "@/lib/format";
import { cx } from "./styles";
import { comparableOf, fmtGap, fmtPrice, observedGapBps, priceRange } from "./scanMath";

type PoolLike = { address: string; dexName: string; flags: readonly string[]; basePriceUsd: number | null; reserveUsd: number | null };

/**
 * Where a token's comparable pools last traded: one dot per pool, sized by liquidity. The ends of the strip are the
 * lowest and highest comparable price, i.e. exactly the observed gap (same pool set, same formula as the backend).
 * Real data only; it is not a time series and not an executable spread.
 */
export default function PoolDots({ pools, variant = "full", dark = false, className, label }: {
  pools: readonly PoolLike[]; variant?: "full" | "mini"; dark?: boolean; className?: string; label?: string;
}) {
  const comp = comparableOf(pools);
  const r = priceRange(pools);
  if (!r) return variant === "mini"
    ? <span className={cx("text-xs", dark ? "text-exec-muted" : "text-muted")}>{comp.length === 1 ? "1 comparable pool" : "No comparable pools"}</span>
    : null;
  const maxLiq = Math.max(...comp.map((p) => p.reserveUsd ?? 0), 1);
  const x = (v: number) => (r.hi === r.lo ? 50 : 4 + ((v - r.lo) / (r.hi - r.lo)) * 92);
  const mini = variant === "mini";
  const dot = dark ? "border-accent-bright bg-accent-bright/30" : "border-accent bg-accent/25";
  const strip = (
    <span className={cx("relative block", mini ? "h-4 w-24" : "h-9 rounded-md", !mini && (dark ? "bg-black/20" : "bg-ink/[.04]"))}
      role="img" aria-label={label ?? `${r.n} comparable pools between ${fmtPrice(r.lo)} and ${fmtPrice(r.hi)}`}>
      <span aria-hidden className={cx("absolute inset-x-[4%] top-1/2 h-px", dark ? "bg-exec-line" : "bg-line-strong")} />
      {[...comp].sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0)).map((p, i) => {
        const size = (mini ? 4 : 7) + Math.sqrt((p.reserveUsd ?? 0) / maxLiq) * (mini ? 5 : 9);
        return (
          <span key={p.address} title={`${p.dexName}: ${fmtPrice(p.basePriceUsd)} · liquidity ${usd(p.reserveUsd)}`}
            style={{ left: `${x(p.basePriceUsd!)}%`, width: size, height: size, animationDelay: `${i * 30}ms` }}
            className={cx("ps-enter absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border", dot)} />
        );
      })}
    </span>
  );
  if (mini) return <span className={cx("inline-block align-middle", className)}>{strip}</span>;
  return (
    <figure className={className}>
      {strip}
      <figcaption className={cx("num mt-1.5 flex justify-between gap-2 font-mono text-[11px]", dark ? "text-exec-muted" : "text-muted")}>
        <span>{fmtPrice(r.lo)}</span>
        <span className="truncate">{r.n} comparable pools · gap {fmtGap(observedGapBps(pools))}</span>
        <span>{fmtPrice(r.hi)}</span>
      </figcaption>
    </figure>
  );
}
