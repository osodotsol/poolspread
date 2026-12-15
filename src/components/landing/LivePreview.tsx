"use client";
import { useRef } from "react";
import Link from "next/link";
import { ArrowRight, CloudOff, RefreshCw } from "lucide-react";
import type { TokenGroup } from "@/lib/clientTypes";
import { arrowNudge, buttonClass, cx } from "../styles";
import { Skeleton, TokenAvatar, ageText, useNow } from "../ui";
import PoolDots from "../PoolDots";
import { fmtGap, fmtPrice, fmtUsdCompact, medianPrice, observedGapBps, symbolOf } from "../scanMath";
import { describeAttempt, useLiveScan } from "./LiveScan";

export const UNIVERSE = { rwa: "Tokenized assets", top: "Most Traded" } as const;
const COLS = "grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_2.6rem_minmax(0,1fr)] sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_2.6rem_4.2rem_minmax(0,0.9fr)] items-center gap-x-3";

/**
 * Compact live scanner for the hero. Rows are the real `/api/scan` result. Hovering or focusing a row shows where
 * its comparable pools last traded; clicking opens the token's workspace. Never shows a placeholder number.
 */
export default function LivePreview() {
  const s = useLiveScan();
  const now = useNow(1000);
  const listRef = useRef<HTMLUListElement>(null);
  const d = s.data;
  const sel = s.rows.find((r) => r.mint === s.selected) ?? null;
  const elapsed = s.startedAt && now ? Math.max(0, Math.round((now - s.startedAt) / 1000)) : 0;
  const fellBack = s.attempts.length > 0;

  // arrow keys move between rows like a terminal list; Enter opens the focused token
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : -1;
    if (n < 0 || n >= s.rows.length) return;
    e.preventDefault();
    listRef.current?.querySelectorAll<HTMLAnchorElement>("a[data-row]")[n]?.focus();
  };

  return (
    <div data-spot="card" className="exec relative overflow-hidden rounded-xl border border-exec-line bg-exec-2/90 text-exec-ink shadow-[0_40px_90px_-40px_rgba(0,0,0,.8)] backdrop-blur">
      <span aria-hidden className="pointer-events-none absolute left-0 top-0 h-3 w-3 border-l border-t border-accent-bright/60" />
      <span aria-hidden className="pointer-events-none absolute bottom-0 right-0 h-3 w-3 border-b border-r border-accent-bright/60" />

      <div className="flex items-center gap-2 border-b border-exec-line px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[.1em]">
        <span className="text-accent-bright">Live scan</span>
        <span className="hidden text-exec-muted sm:inline">· {UNIVERSE[s.universe]}</span>
        <span className="ml-auto inline-flex items-center gap-1.5 normal-case tracking-normal text-exec-muted" role="status" aria-live="polite">
          {s.phase === "ready" && d ? (
            <><span aria-hidden className={cx("h-1.5 w-1.5 rounded-full", d.status === "complete" ? "ps-pulse bg-accent-bright" : "bg-caution-d")} />
              {d.status === "complete" ? "Complete" : `Partial · ${d.succeededTokens}/${d.scannedTokens} tokens`} · {ageText(d.fetchedAt, now)}
              {d.metadata?.coinList.source === "stale" && <span className="text-caution-d" title={`CoinGecko's coin list could not be refreshed; tokenized assets were matched with the copy from ${ageText(d.metadata.coinList.fetchedAt, now)}. Prices and pools are live.`}> · older token list</span>}</>
          ) : s.phase === "loading" ? <><span aria-hidden className="ps-pulse h-1.5 w-1.5 rounded-full bg-exec-muted" />Scanning{elapsed ? ` · ${elapsed}s` : "…"}</>
            : <><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-error-d" />Unavailable</>}
        </span>
      </div>

      {s.phase === "unavailable" ? <Unavailable /> : (
        <>
          {fellBack && (
            <div className="ps-fade flex items-start gap-3 border-b border-caution-d-line/50 bg-caution-d-bg/70 px-4 py-2.5">
              <div className="min-w-0 flex-1 text-[12px] leading-snug">
                <p className="font-semibold text-caution-d">{s.phase === "ready" ? "Showing Most Traded instead" : "Loading Most Traded instead…"}</p>
                <p className="mt-0.5 text-exec-ink/75">
                  We couldn&apos;t refresh the tokenized-asset list right now. {s.phase === "ready" ? "You're viewing available results from the Most Traded market scan" : "Loading the Most Traded market scan"}
                  {s.phase === "ready" && d ? <>, updated {ageText(d.fetchedAt, now)}.</> : "."}
                </p>
              </div>
              <button type="button" onClick={s.retry} title={`Last attempt: ${describeAttempt(s.attempts[0])}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-caution-d-line/70 px-2 py-1 text-[11.5px] font-semibold text-caution-d transition-colors hover:bg-white/5 active:scale-95">
                <RefreshCw className="h-3 w-3" aria-hidden /> Retry
              </button>
            </div>
          )}
          <div className={cx(COLS, "border-b border-exec-line px-4 py-2 font-mono text-[10px] uppercase tracking-[.08em] text-exec-muted")}>
            <span>Token</span><span className="text-right">Price</span><span className="text-right">Pools</span><span className="hidden text-right sm:block">Gap</span><span className="text-right">Liquidity</span>
          </div>
          <ul ref={listRef} aria-label={`Live ${UNIVERSE[s.universe]} scan`} aria-busy={s.phase === "loading" || undefined} className="ps-stagger">
            {s.phase === "loading" && Array.from({ length: 5 }, (_, i) => (
              <li key={i} className={cx(COLS, "h-12 border-b border-exec-line/60 px-4")}>
                <span className="flex items-center gap-2.5"><Skeleton className="h-6 w-6 rounded-full" /><Skeleton className="h-3 w-16" /></span><Skeleton className="ml-auto h-3 w-14" /><Skeleton className="ml-auto h-3 w-6" /><Skeleton className="ml-auto hidden h-3 w-10 sm:block" /><Skeleton className="ml-auto h-3 w-12" />
              </li>
            ))}
            {s.phase === "ready" && s.rows.map((g, i) => <Row key={g.mint} g={g} i={i} on={g.mint === s.selected} symbol={symbolOf(g, d?.symbols)} image={d?.images?.[g.mint]} onKey={onKey} />)}
            {s.phase === "ready" && s.rows.length === 0 && (
              <li className="px-4 py-6 text-center text-[13px] text-exec-muted">
                {d?.status === "complete" ? "No token in this scan has two comparable pools right now." : `The provider answered only part of this scan (${d?.succeededTokens} of ${d?.scannedTokens} tokens), and none of the loaded tokens has two comparable pools.`}
              </li>
            )}
          </ul>

          <div className="min-h-[104px] border-b border-exec-line px-4 py-3">
            {sel ? <SelectedDetail key={sel.mint} g={sel} symbol={symbolOf(sel, d?.symbols)} />
              : s.phase === "loading" ? (
                <p className="text-[12.5px] leading-relaxed text-exec-muted">
                  Scanning 16 tokens across their CoinGecko pools.{elapsed >= 12 ? " The market-data provider is responding slowly; a cold scan can take up to a minute." : " This usually takes 5 to 30 seconds."}
                </p>
              ) : <p className="text-[12.5px] text-exec-muted">Point at a token to see where its pools last traded.</p>}
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[11.5px] text-exec-muted">
        <span>Powered by <a className="font-medium text-exec-ink underline decoration-exec-line underline-offset-2 transition-colors hover:decoration-accent-bright" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a>. Gaps are observations, not profits.</span>
        <Link href="/app" transitionTypes={["ps-page"]} className="group/btn ml-auto inline-flex items-center gap-1 font-semibold text-accent-bright transition-colors hover:text-accent-bright-hover">Open scanner <ArrowRight className={cx("h-3.5 w-3.5", arrowNudge)} aria-hidden /></Link>
      </div>
    </div>
  );
}

function Row({ g, i, on, symbol, image, onKey }: { g: TokenGroup; i: number; on: boolean; symbol: string; image?: string; onKey: (e: React.KeyboardEvent, i: number) => void }) {
  const s = useLiveScan();
  return (
    <li style={{ ["--i" as string]: i }}>
      <Link href={`/app#${g.mint}`} transitionTypes={["ps-page"]} data-row onMouseEnter={() => s.select(g.mint)} onFocus={() => s.select(g.mint)} onKeyDown={(e) => onKey(e, i)}
        aria-label={`${symbol}${g.rwa ? `, ${g.rwa.name}` : ""}: open workspace`}
        className={cx(COLS, "group relative h-12 border-b border-exec-line/60 px-4 text-[13px] outline-offset-[-2px] transition-colors duration-150", on ? "bg-accent-bright/[.08]" : "hover:bg-white/[.03]")}>
        <span aria-hidden className={cx("absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent-bright transition-transform duration-200", on ? "scale-y-100" : "scale-y-0")} />
        <span className="flex min-w-0 items-center gap-2.5">
          <TokenAvatar symbol={symbol} src={image} size={24} dark eager />
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-semibold">{symbol}</span>
            {g.rwa?.name && <span className="block truncate text-[11px] text-exec-muted">{g.rwa.name}</span>}
          </span>
        </span>
        <span className="num text-right font-mono text-[12.5px]">{fmtPrice(medianPrice(g))}</span>
        <span className="num text-right font-mono text-[12.5px] text-exec-muted">{g.pools.length}<span className="opacity-60">/{g.comparablePools}</span></span>
        <span className="num hidden text-right font-mono text-[12.5px] text-exec-muted sm:block">{fmtGap(observedGapBps(g.pools))}</span>
        <span className="num flex items-center justify-end gap-1.5 text-right font-mono text-[12.5px]">{fmtUsdCompact(g.totalReserveUsd)}
          <ArrowRight aria-hidden className={cx("h-3 w-3 shrink-0 text-accent-bright transition-[opacity,translate] duration-150", on ? "opacity-100" : "-translate-x-1 opacity-0 group-hover:translate-x-0 group-hover:opacity-100")} /></span>
      </Link>
    </li>
  );
}

function SelectedDetail({ g, symbol }: { g: TokenGroup; symbol: string }) {
  return (
    <div className="ps-fade">
      <p className="text-[12px] text-exec-muted"><span className="font-semibold text-exec-ink">{symbol}</span> · last-trade price in each comparable pool</p>
      <PoolDots pools={g.pools} dark className="mt-2" />
    </div>
  );
}

function Unavailable() {
  const s = useLiveScan();
  return (
    <div className="ps-fade px-5 py-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-error-d-line/60 bg-error-d-bg/60"><CloudOff className="h-4.5 w-4.5 text-error-d" aria-hidden /></span>
        <div className="min-w-0">
          <p className="font-semibold">Live market data isn&apos;t available right now</p>
          <p className="mt-1 text-[13px] leading-relaxed text-exec-muted">Neither the tokenized-asset scan nor the Most Traded scan could be loaded from CoinGecko, so no token data is shown. Nothing is estimated or filled in.</p>
          <ul className="mt-2 space-y-1 font-mono text-[11px] leading-snug text-exec-muted">
            {s.attempts.map((a) => <li key={a.universe}>{UNIVERSE[a.universe]}: {describeAttempt(a)}</li>)}
          </ul>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 pl-12">
        <button type="button" onClick={s.retry} className={buttonClass("exec", "sm")}><RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry</button>
        <Link href="/app" transitionTypes={["ps-page"]} className={buttonClass("exec-ghost", "sm")}>Open scanner <ArrowRight className={cx("h-3.5 w-3.5", arrowNudge)} aria-hidden /></Link>
      </div>
    </div>
  );
}
