"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, RefreshCw, Search, X } from "lucide-react";
import type { TokenGroup } from "@/lib/clientTypes";
import { usd } from "@/lib/format";
import { fmtGap, fmtPrice, scanPrice } from "../scanMath";
import PoolDots from "../PoolDots";
import { cx, InfoTip, Segmented, Skeleton, Tag, TokenAvatar, ageText, useNow } from "../ui";
import ScanStatus, { FallbackNotice, type ScanFallback } from "./ScanStatus";
import { navigate, type Mode, type ScanState } from "./Workspace";

/** Price cell. An approximate price (no comparable pool) is marked "~" and explained, never shown as a comparable price. */
function PriceCell({ r }: { r: Row }) {
  if (r.price == null) return <span className="text-xs text-muted" title="None of this token's pools reports a price.">No price</span>;
  return r.approx
    ? <span className="text-muted" title="No comparable pool (USDC-paired, quotable, active). Shown: the median last-trade price across all listed pools, for reference only."><span aria-hidden>~</span>{fmtPrice(r.price)}<span className="sr-only"> (approximate, no comparable pool)</span></span>
    : <>{fmtPrice(r.price)}</>;
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const LIQ_STEPS = [{ v: 0, l: "Any liquidity" }, { v: 50_000, l: "≥ $50k" }, { v: 250_000, l: "≥ $250k" }, { v: 1_000_000, l: "≥ $1M" }];
type SortKey = "default" | "symbol" | "price" | "pools" | "gap" | "liq" | "vol";

interface Row { mint: string; symbol: string; name: string | null; image: string | null; pools_: TokenGroup["pools"]; rwa: TokenGroup["rwa"]; price: number | null; approx: boolean; pools: number; comparable: number; gap: number | null; liq: number; vol: number; order: number }


export default function Scanner({ mode, setMode, state, onRefresh, lastViewed, fallback = null }: { mode: Mode; setMode: (m: Mode) => void; state: ScanState; onRefresh: () => void; lastViewed: string | null; fallback?: ScanFallback | null }) {
  const [q, setQ] = useState("");
  const [comparableOnly, setComparableOnly] = useState(false);
  const [minLiq, setMinLiq] = useState(0);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "default", dir: -1 });
  const now = useNow(5000);
  const d = state.data;

  const all: Row[] = useMemo(() => (d?.groups ?? []).map((g, i) => ({
    mint: g.mint, symbol: d?.symbols[g.mint] ?? g.rwa?.symbol ?? `${g.mint.slice(0, 4)}…`, name: g.rwa?.name ?? null, image: d?.images?.[g.mint] ?? null, pools_: g.pools, rwa: g.rwa,
    price: scanPrice(g).value, approx: scanPrice(g).approx, pools: g.pools.length, comparable: g.comparablePools, gap: g.displayedSpreadBps,
    liq: g.totalReserveUsd, vol: g.totalVolume24hUsd, order: i,
  })), [d]);

  const query = q.trim();
  const rows = useMemo(() => {
    const lq = query.toLowerCase();
    const r = all.filter((x) => (!lq || x.symbol.toLowerCase().includes(lq) || (x.name ?? "").toLowerCase().includes(lq) || x.mint.startsWith(query))
      && (!comparableOnly || x.comparable >= 2) && x.liq >= minLiq);
    if (sort.key === "default") return r;
    const val = (x: Row): number | string => ({ symbol: x.symbol.toLowerCase(), price: x.price ?? -1, pools: x.pools, gap: x.gap ?? -1, liq: x.liq, vol: x.vol, default: x.order })[sort.key];
    return [...r].sort((a, b) => { const va = val(a), vb = val(b); return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir; });
  }, [all, query, comparableOnly, minLiq, sort]);
  const pastedMint = MINT_RE.test(query) && !all.some((x) => x.mint === query) ? query : null;

  const th = (key: SortKey, label: React.ReactNode, cls = "text-right", tip?: string) => {
    const active = sort.key === key;
    return (
      <th scope="col" aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={cx("px-3 py-2.5 font-medium", cls)}>
        <span className={cx("inline-flex items-center gap-1", cls === "text-right" && "flex-row-reverse")}>
          {tip && <InfoTip text={tip} label={`About ${typeof label === "string" ? label : "column"}`} />}
          <button type="button" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))}
            className={cx("inline-flex items-center gap-1 uppercase tracking-[.06em] hover:text-ink", active && "text-ink")}>
            {label}{active ? (sort.dir === 1 ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />) : null}
          </button>
        </span>
      </th>
    );
  };

  return (
    <div className="ps-enter space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-accent">Market scanner</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[26px]">Solana tokens trading in more than one pool</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted">Pick a token to compare its pools and check, with live quotes, whether a price difference can actually be traded.</p>
        </div>
        <Segmented<Mode> label="Token universe" value={mode} onChange={setMode}
          options={[{ value: "rwa", label: "Tokenized assets" }, { value: "top", label: "Most traded" }]} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[240px] flex-1">
          <span className="sr-only">Search by symbol, name or mint address</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search symbol, name or paste a mint address"
            className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-9 text-sm outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted hover:border-line-strong focus:border-accent focus:shadow-[0_0_0_3px_rgba(22,122,107,.12)]" />
          {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"><X className="h-4 w-4" aria-hidden /></button>}
        </label>
        <label className={cx("inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[13px] transition-colors duration-150", comparableOnly ? "border-accent/40 bg-accent-soft/50" : "border-line bg-surface hover:border-line-strong")}>
          <input type="checkbox" checked={comparableOnly} onChange={(e) => setComparableOnly(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
          Comparable pools only
          <InfoTip text="Only tokens with at least two USDC-paired, quotable, active pools whose prices are not outliers. These are the pairs a quote check can compare." />
        </label>
        <label className={cx("inline-flex h-10 items-center rounded-lg border pl-3 text-[13px] transition-colors duration-150", minLiq > 0 ? "border-accent/40 bg-accent-soft/50" : "border-line bg-surface hover:border-line-strong")}>
          <span className="sr-only">Minimum total liquidity</span>
          <select value={minLiq} onChange={(e) => setMinLiq(Number(e.target.value))} className="h-full rounded-lg bg-transparent pr-2 outline-none">
            {LIQ_STEPS.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
          </select>
        </label>
      </div>

      {(query || comparableOnly || minLiq > 0) && (
        <div className="ps-fade -mt-2 flex flex-wrap items-center gap-1.5 text-[12px]" aria-label="Active filters">
          {query && <Chip onClear={() => setQ("")}>Search: “{query.length > 18 ? query.slice(0, 18) + "…" : query}”</Chip>}
          {comparableOnly && <Chip onClear={() => setComparableOnly(false)}>Comparable pools only</Chip>}
          {minLiq > 0 && <Chip onClear={() => setMinLiq(0)}>Liquidity {LIQ_STEPS.find((x) => x.v === minLiq)?.l}</Chip>}
          <button type="button" onClick={() => { setQ(""); setComparableOnly(false); setMinLiq(0); }} className="ml-1 rounded px-1.5 py-0.5 font-medium text-muted underline-offset-2 transition-colors hover:text-ink hover:underline">Clear all</button>
        </div>
      )}

      {fallback && <FallbackNotice fallback={fallback} state={state} />}
      <ScanStatus state={state} onRetry={onRefresh} />

      {pastedMint && (
        <button type="button" onClick={() => navigate(pastedMint)} className="ps-fade flex w-full items-center gap-3 rounded-xl border border-accent/30 bg-accent-soft/60 px-4 py-3 text-left text-sm hover:border-accent">
          <Search className="h-4 w-4 text-accent" aria-hidden />
          <span className="min-w-0 flex-1">This mint is not in the current scan. <b>Analyze it directly</b> <span className="block truncate font-mono text-xs text-muted">{pastedMint}</span></span>
          <ArrowRight className="h-4 w-4 text-accent" aria-hidden />
        </button>
      )}

      {/* a failed scan with nothing to show is fully explained by the notice above; an empty "Scanning…" table would contradict it */}
      {(d || state.phase === "loading") && <section aria-labelledby="scan-results" data-spot="card" className="relative overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-3 text-[13px]">
          <h2 id="scan-results" className="font-semibold">
            {d ? <><span key={rows.length} className="ps-fade num inline-block">{rows.length}</span> <span className="font-normal text-muted">of {all.length} tokens</span></> : "Scanning…"}
          </h2>
          {d && <span className="text-muted">{d.scannedTokens} scanned · updated {ageText(d.fetchedAt, now)}</span>}
          <button type="button" onClick={onRefresh} disabled={state.phase === "loading" || state.refreshing}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium text-muted transition-colors duration-150 hover:bg-ink/5 hover:text-ink active:scale-[.97] disabled:opacity-50">
            <RefreshCw className={cx("h-3.5 w-3.5", (state.refreshing || state.phase === "loading") && "ps-spin")} aria-hidden /> {state.refreshing ? "Refreshing" : "Refresh"}
          </button>
        </div>

        {/* desktop / tablet table */}
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="sticky top-0 z-10 bg-surface-2 text-[11px] text-muted">
              <tr>
                {th("symbol", "Token", "text-left")}
                {th("price", "Price", "text-right", "Median last-trade price across the token's comparable pools (CoinGecko on-chain data).")}
                {th("pools", "Pools", "text-right", "Pools listed / pools that can be compared (USDC-paired, quotable, active, not an outlier).")}
                {th("gap", "Observed gap", "text-right", "Difference between the highest and lowest last-trade prices of comparable pools. It is an observation, not a tradeable profit: most gaps disappear after fees and price impact.")}
                <th scope="col" className="px-3 py-2.5 text-left font-medium"><span className="inline-flex items-center gap-1 uppercase tracking-[.06em]">Pool prices <InfoTip text="One dot per comparable pool at its last-trade price, sized by liquidity. The ends of the strip are the observed gap." label="About pool prices" /></span></th>
                {th("liq", "Liquidity", "text-right")}
                {th("vol", "Volume 24h", "text-right")}
                <th scope="col" className="w-px px-3 py-2.5"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody className="ps-stagger">
              {state.phase === "loading" && !d && Array.from({ length: 8 }, (_, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-3 py-3"><div className="flex items-center gap-3"><Skeleton className="h-8 w-8 rounded-full" /><div className="space-y-1.5"><Skeleton className="h-3.5 w-20" /><Skeleton className="h-3 w-28" /></div></div></td>
                  {Array.from({ length: 6 }, (_, j) => <td key={j} className="px-3"><Skeleton className="ml-auto h-3.5 w-16" /></td>)}<td />
                </tr>
              ))}
              {rows.map((r, i) => (
                <tr key={r.mint} onClick={() => navigate(r.mint)} style={{ ["--i" as string]: i }}
                  className={cx("group cursor-pointer border-t border-line transition-colors duration-150", r.mint === lastViewed ? "bg-accent-soft/45" : "hover:bg-accent-soft/30")}>
                  <td className={cx("px-3 py-2.5 transition-shadow duration-150", r.mint === lastViewed ? "shadow-[inset_3px_0_0_var(--accent)]" : "group-hover:shadow-[inset_3px_0_0_var(--line-strong)]")}>
                    <div className="flex items-center gap-3">
                      <TokenAvatar symbol={r.symbol} src={r.image} eager={i < 8} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5"><span className="font-semibold">{r.symbol}</span>{r.rwa && <Tag tone="info" title={`CoinGecko category: ${r.rwa.category}`}>RWA</Tag>}{r.mint === lastViewed && <Tag tone="accent">Last viewed</Tag>}</div>
                        <div className="truncate text-xs text-muted">{r.name ? `${r.name} · ` : ""}<span className="font-mono">{r.mint.slice(0, 4)}…{r.mint.slice(-4)}</span></div>
                      </div>
                    </div>
                  </td>
                  <td className="num px-3 text-right"><PriceCell r={r} /></td>
                  <td className="num px-3 text-right">{r.pools}<span className="text-muted"> / {r.comparable}</span></td>
                  <td className="num px-3 text-right text-muted">{r.gap != null ? fmtGap(r.gap) : <span className="text-xs" title="An observed gap needs at least two comparable pools (USDC-paired, quotable, active, not an outlier). This token has fewer.">Needs 2+ pools</span>}</td>
                  <td className="px-3"><PoolDots pools={r.pools_} variant="mini" label={`${r.symbol} pool prices`} /></td>
                  <td className="num px-3 text-right">{usd(r.liq)}</td>
                  <td className="num px-3 text-right">{usd(r.vol)}</td>
                  <td className="px-3 text-right">
                    <button type="button" onClick={(e) => { e.stopPropagation(); navigate(r.mint); }} aria-label={`Analyze ${r.symbol}`}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-medium text-accent opacity-75 transition-[opacity,background-color] duration-150 hover:bg-accent-soft group-hover:opacity-100">
                      Analyze <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* mobile list */}
        <ul className="ps-stagger divide-y divide-line lg:hidden">
          {state.phase === "loading" && !d && Array.from({ length: 6 }, (_, i) => <li key={i} className="flex items-center gap-3 px-4 py-3"><Skeleton className="h-9 w-9 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-3 w-40" /></div></li>)}
          {rows.map((r, i) => (
            <li key={r.mint} style={{ ["--i" as string]: i }}>
              <button type="button" onClick={() => navigate(r.mint)} className={cx("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 active:bg-accent-soft/50", r.mint === lastViewed && "bg-accent-soft/45 shadow-[inset_3px_0_0_var(--accent)]")}>
                <TokenAvatar symbol={r.symbol} src={r.image} size={36} eager={i < 6} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5"><span className="font-semibold">{r.symbol}</span>{r.rwa && <Tag tone="info">RWA</Tag>}<span className="num ml-auto text-sm"><PriceCell r={r} /></span></span>
                  <span className="num mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                    <span>{r.pools} pools · {r.comparable} comparable</span><span>Liq {usd(r.liq)}</span><span>{r.gap != null ? `Gap ${fmtGap(r.gap)}` : "Gap needs 2+ comparable pools"}</span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>

        {d && rows.length === 0 && (
          <div className="ps-fade px-4 py-8 text-center text-sm text-muted">
            {all.length === 0
              ? (d.status === "complete" ? "This scan found no tokens with two or more pools." : "No tokens could be loaded in this scan. See the notice above.")
              : "No tokens match these filters."}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-surface-2 px-4 py-2.5 text-xs text-muted">
          <span>Market and on-chain pool data by <a className="font-medium underline hover:text-ink" href={d?.attribution?.links.coingecko ?? "https://www.coingecko.com/en/api"} target="_blank" rel="noreferrer">CoinGecko</a> and <a className="font-medium underline hover:text-ink" href={d?.attribution?.links.geckoterminal ?? "https://www.geckoterminal.com"} target="_blank" rel="noreferrer">GeckoTerminal</a>.</span>
          <span className="sm:ml-auto">Observed gaps use last-trade prices and are not executable.</span>
        </div>
      </section>}
    </div>
  );
}

function Chip({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
  return (
    <span className="ps-enter inline-flex items-center gap-1 rounded-full border border-accent/25 bg-accent-soft/60 py-0.5 pl-2.5 pr-1 text-accent-ink">
      {children}
      <button type="button" onClick={onClear} aria-label="Remove filter" className="rounded-full p-0.5 transition-colors hover:bg-accent/15"><X className="h-3 w-3" aria-hidden /></button>
    </span>
  );
}
