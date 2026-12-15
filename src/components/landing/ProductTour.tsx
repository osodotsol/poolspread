"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, CircleDot, Route } from "lucide-react";
import type { TokenGroup } from "@/lib/clientTypes";
import { arrowNudge, buttonClass, cx } from "../styles";
import { comparablePools, fmtGap, fmtPrice, fmtUsdCompact, medianPrice, observedGapBps, symbolOf } from "../scanMath";
import PoolDots from "../PoolDots";
import { TokenAvatar } from "../ui";
import { OUTCOMES } from "../outcomes";
import { useLiveScan } from "./LiveScan";

const STEPS = [
  { k: "Discover", q: "Where is this token trading?", d: "The scanner lists Solana tokens that trade in more than one pool, including tokenized stocks and other real-world assets, with their liquidity and the observed gap between pools." },
  { k: "Compare", q: "How do its pools compare?", d: "Line up a token's pools: last-trade price, difference from the median, liquidity, how recently each traded, and which ones Jupiter can quote." },
  { k: "Verify", q: "What would I actually receive?", d: "Request live Jupiter quotes: buy in one pool, then sell exactly the token amount you received in another. A quote only counts if its route goes 100% through the pool you chose. Pool fees are already inside quotes; network cost is estimated once." },
  { k: "Decide", q: "Is the gap real?", d: "Every check ends in one of three outcomes, with the reason, the costs and the full technical evidence: route hops, AMM keys and raw amounts." },
] as const;

/**
 * Scroll-linked walkthrough. Desktop: the text steps scroll while one panel stays in view and follows the step in the
 * middle of the screen. Mobile: each step carries its own panel. Panels use the landing page's live scan; without it
 * they show a labelled, number-free illustration.
 */
export default function ProductTour() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
    }, { rootMargin: "-45% 0px -50% 0px" });
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  const go = (i: number) => refs.current[i]?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-12">
      <ol className="relative space-y-3 lg:space-y-0">
        {/* progress rail */}
        <span aria-hidden className="absolute bottom-6 left-[15px] top-6 hidden w-px bg-line lg:block" />
        <span aria-hidden className="absolute left-[15px] top-6 hidden w-px origin-top bg-accent transition-[height] duration-300 ease-out lg:block" style={{ height: `calc(${active / (STEPS.length - 1)} * (100% - 3rem))` }} />
        {STEPS.map((s, i) => (
          <li key={s.k} ref={(el) => { refs.current[i] = el; }} data-step={i} className="lg:flex lg:min-h-[200px] lg:items-center">
            <div className={cx("w-full rounded-2xl border p-5 transition-[background-color,border-color,opacity] duration-200 lg:border-transparent lg:bg-transparent lg:py-4 lg:pl-12 lg:pr-0", active === i ? "border-line bg-surface lg:opacity-100" : "border-line bg-surface lg:opacity-50")}>
              <button type="button" onClick={() => go(i)} aria-current={active === i ? "step" : undefined} className="group flex w-full items-center gap-3 text-left lg:-ml-12">
                <span className={cx("relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-xs transition-colors duration-200", active >= i ? "border-accent bg-accent text-white" : "border-line-strong bg-canvas text-muted")}>0{i + 1}</span>
                <span className="text-xl font-semibold tracking-tight group-hover:text-accent-ink">{s.k}</span>
              </button>
              <p className="mt-2 text-[13px] font-medium text-accent-ink">{s.q}</p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{s.d}</p>
              {i < 3 && <div className="mt-4 lg:hidden"><Panel step={i} /></div>}
            </div>
          </li>
        ))}
      </ol>
      <div className="hidden lg:block">
        <div className="sticky top-24">
          <Panel step={active} key={active} />
          <div className="mt-3 flex items-center gap-1.5" role="tablist" aria-label="Walkthrough steps">
            {STEPS.map((s, i) => (
              <button key={s.k} type="button" role="tab" aria-selected={active === i} aria-label={s.k} onClick={() => go(i)}
                className={cx("h-1.5 rounded-full transition-all duration-200", active === i ? "w-8 bg-accent" : "w-4 bg-line-strong hover:bg-muted")} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- panels */
function Frame({ title, children, live, footer }: { title: string; children: React.ReactNode; live: boolean; footer?: React.ReactNode }) {
  return (
    <div data-spot="card" className="ps-fade relative overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_24px_60px_-36px_rgba(24,33,31,.45)]">
      <div className="flex items-center gap-2 border-b border-line bg-surface-2 px-4 py-2.5 font-mono text-[11px] uppercase tracking-[.08em] text-muted">
        <span className="text-accent">{"//"}{title}</span>
        <span className={cx("ml-auto rounded border px-1.5 py-px text-[10px]", live ? "border-accent/30 text-accent-ink" : "border-line-strong")}>{live ? "Live data" : "Illustration · no numbers"}</span>
      </div>
      <div className="p-4">{children}</div>
      {footer && <div className="border-t border-line bg-surface-2 px-4 py-2.5 text-xs text-muted">{footer}</div>}
    </div>
  );
}
/** Neutral bar standing in for a value in an illustration. */
const Bar = ({ w = "w-16" }: { w?: string }) => <span aria-hidden className={cx("inline-block h-2.5 rounded-full bg-ink/10", w)} />;

function Panel({ step }: { step: number }) {
  const s = useLiveScan();
  const g = s.rows.find((r) => r.mint === s.selected) ?? null;
  const sym = g ? symbolOf(g, s.data?.symbols) : null;
  if (step === 0) return <DiscoverPanel />;
  if (step === 1) return g && sym ? <ComparePanel g={g} sym={sym} /> : <CompareIllustration />;
  if (step === 2) return <VerifyPanel g={g} sym={sym} />;
  return <DecidePanel />;
}

function DiscoverPanel() {
  const s = useLiveScan();
  const live = s.phase === "ready" && s.rows.length > 0;
  return (
    <Frame title="discover" live={live} footer={live ? "Select a token: the next steps follow it." : s.phase === "loading" ? "Waiting for the live scan…" : "Live scan unavailable: showing the interface only."}>
      <ul className="space-y-1">
        {live ? s.rows.slice(0, 5).map((g) => {
          const on = g.mint === s.selected;
          return (
            <li key={g.mint}>
              <button type="button" aria-pressed={on} onClick={() => s.select(g.mint)}
                className={cx("flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors duration-150", on ? "border-accent/40 bg-accent-soft/50" : "border-transparent hover:bg-ink/[.035]")}>
                <TokenAvatar symbol={symbolOf(g, s.data?.symbols)} src={s.data?.images?.[g.mint]} size={22} />
                <span className="w-16 truncate font-semibold">{symbolOf(g, s.data?.symbols)}</span>
                <span className="num font-mono text-[12.5px] text-muted">{g.pools.length} pools · {g.comparablePools} comparable</span>
                <span className="num ml-auto font-mono text-[12.5px]">{fmtUsdCompact(g.totalReserveUsd)}</span>
              </button>
            </li>
          );
        }) : Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-3 py-2.5"><span className="w-20 text-sm font-semibold text-muted">Token</span><Bar w="w-28" /><span className="ml-auto"><Bar /></span></li>
        ))}
      </ul>
    </Frame>
  );
}

function ComparePanel({ g, sym }: { g: TokenGroup; sym: string }) {
  const mid = medianPrice(g);
  // the table lists the 5 most liquid comparable pools; the strip above always covers all of them
  const all = comparablePools(g).sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0));
  const pools = all.slice(0, 5);
  return (
    <Frame title={`compare · ${sym}`} live footer={<>Last-trade prices from GeckoTerminal. The observed gap ({fmtGap(observedGapBps(g.pools))}) is not a tradeable profit.</>}>
      <PoolDots pools={g.pools} />
      <table className="mt-3 w-full text-[13px]">
        <thead className="text-left font-mono text-[10px] uppercase tracking-[.08em] text-muted"><tr><th className="pb-1.5 font-normal">Pool</th><th className="pb-1.5 text-right font-normal">Last trade</th><th className="pb-1.5 text-right font-normal">vs median</th><th className="pb-1.5 text-right font-normal">Liquidity</th></tr></thead>
        <tbody>
          {pools.map((p) => {
            const bps = mid && p.basePriceUsd ? Math.round((p.basePriceUsd / mid - 1) * 1e4) : null;
            return (
              <tr key={p.address} className="border-t border-line">
                <td className="py-1.5 font-medium">{p.dexName}</td>
                <td className="num py-1.5 text-right font-mono">{fmtPrice(p.basePriceUsd)}</td>
                <td className="num py-1.5 text-right font-mono text-muted">{bps == null ? "–" : `${bps > 0 ? "+" : ""}${bps} bps`}</td>
                <td className="num py-1.5 text-right font-mono">{fmtUsdCompact(p.reserveUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {all.length > pools.length && <p className="mt-2 text-xs text-muted">+{all.length - pools.length} more comparable pools shown on the strip and in the app.</p>}
    </Frame>
  );
}

function CompareIllustration() {
  return (
    <Frame title="compare" live={false} footer="Interface illustration. Real pool prices appear here when the live scan is available.">
      <div className="relative h-9 rounded-md bg-ink/[.04]"><span aria-hidden className="absolute inset-x-[4%] top-1/2 h-px bg-line-strong" />
        {[12, 38, 47, 81].map((x) => <span key={x} aria-hidden style={{ left: `${x}%` }} className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-line-strong bg-ink/10" />)}
      </div>
      <ul className="mt-3 space-y-2 text-[13px]">
        {["Pool A", "Pool B", "Pool C"].map((p) => <li key={p} className="flex items-center gap-3 border-t border-line pt-2"><span className="w-16 font-medium text-muted">{p}</span><Bar /><span className="ml-auto flex gap-3"><Bar w="w-12" /><Bar w="w-14" /></span></li>)}
      </ul>
    </Frame>
  );
}

function VerifyPanel({ g, sym }: { g: TokenGroup | null; sym: string | null }) {
  const [a, b] = g ? comparablePools(g).sort((x, y) => (y.reserveUsd ?? 0) - (x.reserveUsd ?? 0)) : [];
  const live = !!(g && a && b);
  const leg = (n: number, title: string, pool: string, detail: string) => (
    <li className="flex gap-3 rounded-xl border border-exec-line bg-exec-2 p-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-exec-3 font-mono text-[11px] text-accent-bright">{n}</span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-exec-ink">{title}</span><span className="block truncate text-[12.5px] text-exec-muted">{pool}</span><span className="mt-1 block text-[12px] text-exec-muted">{detail}</span></span>
    </li>
  );
  return (
    <div className="exec ps-fade overflow-hidden rounded-2xl bg-exec text-exec-ink shadow-[0_24px_60px_-30px_rgba(18,36,33,.7)]">
      <div className="flex items-center gap-2 border-b border-exec-line px-4 py-2.5 font-mono text-[11px] uppercase tracking-[.08em] text-exec-muted">
        <span className="text-accent-bright">{"//"}verify{sym ? ` · ${sym}` : ""}</span>
        <span className="ml-auto rounded border border-exec-line px-1.5 py-px text-[10px]">{live ? "Real pools · no quote requested" : "Illustration · no numbers"}</span>
      </div>
      <ol className="space-y-2 p-4">
        {leg(1, `Buy ${sym ?? "the token"} with USDC`, live ? `${a.dexName} · ${a.address.slice(0, 4)}…${a.address.slice(-4)}` : "Pool A", "Jupiter quote, route checked: 100% through this pool")}
        <li aria-hidden className="flex justify-center text-exec-muted"><Route className="h-4 w-4 rotate-90" /></li>
        {leg(2, "Sell exactly that amount back to USDC", live ? `${b.dexName} · ${b.address.slice(0, 4)}…${b.address.slice(-4)}` : "Pool B", "Uses the exact raw token amount from leg 1, no rounding")}
      </ol>
      <div className="border-t border-exec-line px-4 py-3">
        <p className="font-mono text-[10.5px] uppercase tracking-[.08em] text-exec-muted">What the app checks on every quote</p>
        <ul className="mt-2 grid grid-cols-2 gap-2 text-[12px] text-exec-muted">
          {["Pool identity, per leg", "Fees counted once (inside quotes)", "Network cost, estimated separately", "Evidence kept for every step"].map((t) => <li key={t} className="flex items-center gap-1.5"><CircleDot className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />{t}</li>)}
        </ul>
      </div>
      <div className="flex items-center gap-3 border-t border-exec-line px-4 py-3">
        <p className="text-[11.5px] leading-snug text-exec-muted">Quotes only run in the app, when you ask. Nothing is signed or sent.</p>
        <Link href={g ? `/app#${g.mint}` : "/app"} transitionTypes={["ps-page"]} className={cx(buttonClass("exec", "sm"), "ml-auto shrink-0")}>Run this check <ArrowRight className={cx("h-3.5 w-3.5", arrowNudge)} aria-hidden /></Link>
      </div>
    </div>
  );
}

function DecidePanel() {
  return (
    <Frame title="decide" live={false} footer="Each outcome comes with its reasons, the cost breakdown and the raw evidence.">
      <ol className="divide-y divide-line">
        {OUTCOMES.map((o, i) => (
          <li key={o.key} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 py-3 first:pt-1 last:pb-1">
            <span className="pt-0.5 font-mono text-[11px] text-muted">0{i + 1}</span>
            <span>
              <span className={cx("inline-flex items-center gap-2 text-sm font-semibold", o.text)}><o.icon className="h-4 w-4" aria-hidden />{o.label}</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-muted">{o.short}</span>
            </span>
          </li>
        ))}
      </ol>
    </Frame>
  );
}
