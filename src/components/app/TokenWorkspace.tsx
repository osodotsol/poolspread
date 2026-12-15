"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ExternalLink, RefreshCw } from "lucide-react";
import type { PoolRow, RiskResponse, TokenGroup, TokenResponse } from "@/lib/clientTypes";
import { apiError, FLAG, FRESHNESS_REASON, ISSUE_CODE, quoteSymbol } from "@/lib/copy";
import { usd } from "@/lib/format";
import { USDC_MINT } from "@/lib/types";
import { Address, Button, cx, Dot, InfoTip, Notice, Skeleton, Tag, TokenAvatar, ageText, useNow } from "../ui";
import ExecutionPanel from "./ExecutionPanel";
import RiskPanel from "./RiskPanel";
import { comparableOf, fmtPrice, observedGapBps } from "../scanMath";
import { navigate } from "./Workspace";
import { useVisiblePoll } from "./usePolling";

/** Token page auto-refresh gap: the server caches pools for 30 s, so this is the freshest honest cadence. */
const TOKEN_POLL_MS = 30_000;

type Load<T> = { data: T | null; err: string | null; loading: boolean };
/**
 * `retry()` shows the skeleton again (explicit user action). `reload()` refreshes silently: the current data stays on screen,
 * and a failed reload keeps it (it resolves false so the poller can back off); only the data's own fetchedAt advances on success.
 */
function useJson<T>(url: string): [Load<T>, () => void, () => Promise<boolean>] {
  const [nonce, setNonce] = useState(0);
  const [s, setS] = useState<Load<T>>({ data: null, err: null, loading: true });
  useEffect(() => {
    const ac = new AbortController();
    fetch(url, { signal: ac.signal, cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? `http_${r.status}`); setS({ data: j as T, err: null, loading: false }); })
      .catch((e) => { if (e?.name !== "AbortError") setS({ data: null, err: e instanceof TypeError ? "network" : String(e.message), loading: false }); });
    return () => ac.abort();
  }, [url, nonce]);
  const retry = useCallback(() => { setS({ data: null, err: null, loading: true }); setNonce((n) => n + 1); }, []);
  const reload = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(60_000), headers: { "x-ps-poll": "1" } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return false;
      setS({ data: j as T, err: null, loading: false });
      return true;
    } catch { return false; }
  }, [url]);
  return [s, retry, reload];
}

export const isQuotable = (p: PoolRow) => p.quoteMint === USDC_MINT && !!p.jupiterLabel;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };

export default function TokenWorkspace({ mint, group, scanSymbol }: { mint: string; group: TokenGroup | null; scanSymbol: string | null }) {
  const [tok, retryTok, reloadTok] = useJson<TokenResponse>(`/api/token/${mint}`);
  const [risk, retryRisk] = useJson<RiskResponse>(`/api/token/${mint}/risk`);
  const d = tok.data;
  // Automatic refresh of POOLS and the CoinGecko price only (every 30 s while visible). It never requests quotes or risk data.
  useVisiblePoll(reloadTok, { intervalMs: TOKEN_POLL_MS, enabled: !!tok.data, resetKey: mint });
  const now = useNow(5000);
  const symbol = d?.meta?.symbol ?? scanSymbol ?? `${mint.slice(0, 4)}…`;
  // decimals from CoinGecko metadata, else from the on-chain mint; never guessed
  const decimals = d?.meta?.decimals ?? risk.data?.report.decimals ?? null;

  // default pair: unflagged, recently traded, most liquid pools first (stale pools would make the check unverified)
  const fresh = (p: PoolRow) => (p.freshness === "fresh" ? 0 : p.freshness === "unknown" ? 1 : 2);
  const quotable = useMemo(() => (d?.pools ?? []).filter(isQuotable)
    .sort((a, b) => (a.flags.length === 0 ? 0 : 1) - (b.flags.length === 0 ? 0 : 1) || fresh(a) - fresh(b) || (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0)), [d]);
  const [buyPick, setBuy] = useState<string | null>(null);
  const [sellPick, setSell] = useState<string | null>(null);
  const buy = buyPick ?? quotable[0]?.address ?? "";
  const sell = sellPick ?? quotable[1]?.address ?? quotable[0]?.address ?? "";

  return (
    <div className="ps-enter space-y-5">
      <button type="button" onClick={() => navigate(null)} className="group inline-flex items-center gap-1.5 text-[13px] font-medium text-muted transition-colors hover:text-ink">
        <ArrowLeft className="h-4 w-4 transition-transform duration-150 group-hover:-translate-x-0.5" aria-hidden /> All tokens
      </button>

      {/* A. identity */}
      <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex min-w-0 items-center gap-3">
          <TokenAvatar symbol={symbol} src={d?.meta?.imageUrl} size={44} eager />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{symbol}</h1>
              {d?.meta?.name && <span className="text-muted">{d.meta.name}</span>}
              {group?.rwa && <Tag tone="info" title={`CoinGecko category: ${group.rwa.category}`}>Tokenized asset</Tag>}
              {risk.data && <Tag tone="muted">{risk.data.report.program === "token-2022" ? "Token-2022" : "SPL Token"}</Tag>}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted"><span>Mint</span><Address value={mint} chars={6} /></div>
          </div>
        </div>
        <div className="ml-auto text-right">
          {d ? (
            <>
              <p className="num text-2xl font-semibold tracking-tight">{d.meta?.priceUsd != null ? fmtPrice(d.meta.priceUsd) : "–"}</p>
              <p className="text-xs text-muted">{d.meta?.priceUsd != null ? <>CoinGecko token price · {ageText(d.meta.priceFetchedAt ?? d.fetchedAt, now)}</> : d.metaError ? `Price lookup failed (${ISSUE_CODE[d.metaError] ?? d.metaError}): not "no price"` : "CoinGecko lists no price for this token"} · pools loaded {ageText(d.fetchedAt, now)}</p>
            </>
          ) : tok.loading ? <Skeleton className="h-8 w-28" /> : null}
        </div>
      </header>

      {d && <Summary pools={d.pools} quotable={quotable.length} scanGap={group?.displayedSpreadBps ?? null} />}

      {/* small screens: the three sections are stacked, so offer direct jumps */}
      <nav aria-label="Token sections" className="sticky top-14 z-30 -mx-4 flex gap-1 border-b border-line bg-canvas/95 px-4 py-2 text-[13px] backdrop-blur sm:-mx-6 sm:px-6 xl:hidden">
        {[["#pools-h", "Pools"], ["#exec", "Verify trade"], ["#risk-h", "Token risk"]].map(([h, l]) => (
          <a key={h} href={h} onClick={(e) => { e.preventDefault(); document.querySelector(h)?.scrollIntoView({ block: "start" }); }}
            className="rounded-md border border-line bg-surface px-3 py-1.5 font-medium text-muted transition-colors duration-150 hover:border-line-strong hover:text-ink">{l}</a>
        ))}
      </nav>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section aria-labelledby="pools-h" aria-busy={!d && !tok.err ? true : undefined} className="min-w-0 scroll-mt-28 space-y-3 xl:col-start-1">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-accent">1 · Compare pools</p>
              <h2 id="pools-h" className="mt-1 scroll-mt-32 text-lg font-semibold tracking-tight">Where {symbol} trades</h2>
            </div>
            <details className="relative text-[13px]">
              <summary className="rounded-md px-2 py-1 font-medium text-accent transition-colors duration-150 hover:bg-accent-soft/60">Why do pool prices differ?</summary>
              <div className="ps-details-body absolute right-0 z-20 mt-2 w-80 space-y-2 rounded-xl border border-line bg-surface p-4 text-[13px] leading-relaxed text-ink/80 shadow-xl">
                <p>Each pool shows the price of <b>its own last trade</b>. A pool that has not traded recently can show an old price.</p>
                <p>Thin pools move a lot on small trades, and every pool charges its own fee. Those costs only appear when you request a real quote.</p>
                <p>That is why PoolSpread treats price gaps as observations and verifies them with live quotes on the right.</p>
              </div>
            </details>
          </div>
          {tok.err ? (
            <Notice tone="neg" title="Pools could not be loaded." action={<Button variant="secondary" size="sm" onClick={retryTok}><RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry</Button>}>{apiError(tok.err)}</Notice>
          ) : <PoolTable pools={d?.pools ?? null} symbol={symbol} buy={buy} sell={sell} onPick={(side, a) => (side === "buy" ? setBuy(a) : setSell(a))} attributionLinks={d?.attribution?.links} />}
        </section>

        <aside id="exec" aria-label="Execution check" className="scroll-mt-28 xl:sticky xl:top-20 xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <ExecutionPanel mint={mint} symbol={symbol} decimals={decimals} pools={d?.pools ?? []} quotable={quotable} loading={tok.loading} loadError={tok.err}
            buy={buy} sell={sell} setBuy={setBuy} setSell={setSell} />
        </aside>

        <section aria-labelledby="risk-h" className="min-w-0 xl:col-start-1">
          <RiskPanel state={risk} onRetry={retryRisk} symbol={symbol} />
        </section>
      </div>
    </div>
  );
}

/**
 * The observed gap is computed from the pools shown on this page (same comparable set and formula as the scanner,
 * see scanMath). The scanner's figure comes from an earlier snapshot; when the two differ, both are shown and the
 * difference is explained, instead of mixing timestamps silently.
 */
function Summary({ pools, quotable, scanGap }: { pools: PoolRow[]; quotable: number; scanGap: number | null }) {
  const gap = observedGapBps(pools);
  const liq = pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0);
  const vol = pools.reduce((s, p) => s + (p.volumeUsd.h24 ?? 0), 0);
  const items: [string, string, string?][] = [
    ["Pools listed", String(pools.length)],
    ["Quotable pairs", String(quotable), "USDC-paired pools on DEXes Jupiter can target. Only these can be verified with quotes."],
    ["Total liquidity", usd(liq)],
    ["Volume 24h", usd(vol)],
  ];
  const n = comparableOf(pools).length;
  if (gap != null) items.push(["Observed gap", `${gap.toFixed(1)} bps`, `Highest vs lowest last-trade price across the ${n} comparable pools below (USDC-paired, quotable, active, within 5% of the median). Not a tradeable profit.${scanGap != null && scanGap !== gap ? ` The scanner showed ${scanGap.toFixed(1)} bps from its earlier snapshot; prices have moved since.` : ""}`]);
  return (
    // flex-grow rows: an odd number of items never leaves an empty cell
    <dl data-spot="card" className="relative flex flex-wrap gap-px overflow-hidden rounded-2xl border border-line bg-line">
      {items.map(([k, v, tip]) => (
        <div key={k} className="min-w-0 flex-1 basis-[40%] bg-surface px-4 py-3 sm:basis-[28%] lg:basis-0">
          <dt className="flex items-center gap-1 text-xs text-muted">{k}{tip && <InfoTip text={tip} />}</dt>
          <dd className="num mt-0.5 text-lg font-semibold tracking-tight">{v}{k === "Observed gap" && scanGap != null && gap != null && scanGap !== gap && <span className="ml-2 align-middle text-xs font-normal text-muted">scanner: {scanGap.toFixed(1)}</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

function Freshness({ p, now }: { p: PoolRow; now: number }) {
  if (p.freshness === "fresh") return <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Dot tone="pos" /><span className="num">{ageText(p.lastTradeMs, now)}</span><span className="sr-only">fresh</span></span>;
  if (p.freshness === "stale") return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-warn"><Dot tone="warn" />{p.lastTradeMs ? <span className="num">{ageText(p.lastTradeMs, now)}</span> : "No recent trades"}
      <InfoTip text={p.lastTradeMs ? "Stale: the last trade is older than 30 minutes, so this price may be out of date." : (FRESHNESS_REASON[p.freshnessReason ?? ""] ?? "No recent trades.")} label="About stale pools" />
    </span>
  );
  const notChecked = p.freshnessReason === "not_checked";
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted"><Dot tone="muted" />{notChecked ? "Not checked" : "Unavailable"}
      <InfoTip text={FRESHNESS_REASON[p.freshnessReason ?? ""] ?? "Freshness could not be determined. This is not a statement about market activity."} label="About freshness" />
    </span>
  );
}

function Availability({ p }: { p: PoolRow }) {
  const flags = p.flags.filter((f) => f !== "non_usdc_quote" && f !== "not_quotable");
  return (
    <span className="flex flex-wrap gap-1">
      {isQuotable(p) ? <Tag tone="accent">Quotable</Tag> : p.quoteMint !== USDC_MINT ? <Tag tone="muted" title={FLAG.non_usdc_quote.detail}>Not USDC-paired</Tag> : <Tag tone="muted" title={FLAG.not_quotable.detail}>DEX not quotable</Tag>}
      {flags.map((f) => <Tag key={f} tone={FLAG[f]?.tone ?? "muted"} title={FLAG[f]?.detail}>{FLAG[f]?.label ?? f}</Tag>)}
    </span>
  );
}

function PickButtons({ p, buy, sell, onPick, symbol }: { p: PoolRow; buy: string; sell: string; onPick: (s: "buy" | "sell", a: string) => void; symbol: string }) {
  if (!isQuotable(p)) return <span className="text-xs text-muted">–</span>;
  const b = buy === p.address, s = sell === p.address;
  const cls = (on: boolean) => cx("h-7 rounded-md border px-2 text-xs font-semibold transition-[background-color,border-color,color,scale] duration-150 active:scale-95", on ? "ps-flash border-exec bg-exec text-exec-ink" : "border-line text-muted hover:border-ink/40 hover:bg-ink/[.03] hover:text-ink");
  // keys include the pressed state, so a newly picked button remounts and plays its one-shot flash
  return (
    <span className="inline-flex gap-1">
      <button key={`b${b}`} type="button" aria-pressed={b} onClick={() => onPick("buy", p.address)} className={cls(b)} aria-label={`Buy ${symbol} in ${p.dexName} pool ${p.address}`}>Buy</button>
      <button key={`s${s}`} type="button" aria-pressed={s} onClick={() => onPick("sell", p.address)} className={cls(s)} aria-label={`Sell ${symbol} in ${p.dexName} pool ${p.address}`}>Sell</button>
    </span>
  );
}

function PoolTable({ pools, symbol, buy, sell, onPick, attributionLinks }: { pools: PoolRow[] | null; symbol: string; buy: string; sell: string; onPick: (s: "buy" | "sell", a: string) => void; attributionLinks?: { coingecko: string; geckoterminal: string } }) {
  const now = useNow(5000);
  const mid = useMemo(() => median((pools ?? []).filter((p) => p.flags.length === 0 && p.basePriceUsd).map((p) => p.basePriceUsd!)), [pools]);
  const vs = (p: PoolRow) => (mid && p.basePriceUsd ? Math.round((p.basePriceUsd / mid - 1) * 1e4) : null);
  const pair = (p: PoolRow) => `${symbol}/${quoteSymbol(p.quoteMint) ?? p.quoteMint.slice(0, 4) + "…"}`;
  const gt = (a: string) => `https://www.geckoterminal.com/solana/pools/${a}`;
  const legOf = (p: PoolRow) => (buy === p.address && sell === p.address ? "Both legs" : buy === p.address ? "Buy leg" : sell === p.address ? "Sell leg" : null);
  const edge = (p: PoolRow) => (buy === p.address ? "shadow-[inset_3px_0_0_var(--accent)]" : sell === p.address ? "shadow-[inset_3px_0_0_var(--exec)]" : "");
  const rowCls = (p: PoolRow) => cx("group border-t border-line transition-colors duration-150", legOf(p) ? "bg-accent-soft/30" : "hover:bg-surface-2");
  const legTag = (p: PoolRow) => { const l = legOf(p); return l ? <span key={l} className="ps-fade ml-1.5 rounded bg-exec px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide text-exec-ink">{l}</span> : null; };

  return (
    <div data-spot="card" className="relative overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[780px] text-sm">
          <thead className="bg-surface-2 text-left text-[11px] uppercase tracking-[.06em] text-muted">
            <tr>
              <th scope="col" className="px-3 py-2.5 font-medium">Pool</th>
              <th scope="col" className="px-2 text-right font-medium"><span className="inline-flex items-center gap-1">Price <InfoTip text="Last-trade price. Below it: difference from the median of the comparable pools in basis points (100 bps = 1%)." /></span></th>
              <th scope="col" className="px-2 text-right font-medium">Liquidity</th>
              <th scope="col" className="px-2 text-right font-medium">Vol 24h</th>
              <th scope="col" className="px-2 font-medium">Last trade</th>
              <th scope="col" className="px-2 font-medium">Quote status</th>
              <th scope="col" className="px-3 text-right font-medium">Use in check</th>
            </tr>
          </thead>
          <tbody className="ps-stagger">
            {!pools && Array.from({ length: 6 }, (_, i) => <tr key={i} className="border-t border-line"><td colSpan={7} className="px-3 py-3"><Skeleton className="h-5 w-full" /></td></tr>)}
            {pools?.map((p, i) => (
              <tr key={p.address} className={rowCls(p)} style={{ ["--i" as string]: Math.min(i, 10) }}>
                <td className={cx("px-3 py-2.5 transition-shadow duration-200", edge(p))}>
                  <div className="whitespace-nowrap font-medium">{p.dexName} <span className="font-normal text-muted">· {pair(p)}</span>{legTag(p)}</div>
                  <div className="flex items-center gap-1 whitespace-nowrap text-muted"><Address value={p.address} />
                    <a href={gt(p.address)} target="_blank" rel="noreferrer" aria-label={`Open pool ${p.address} on GeckoTerminal`} className="rounded p-0.5 hover:text-ink"><ExternalLink className="h-3.5 w-3.5" aria-hidden /></a></div>
                </td>
                <td className="num px-2 text-right">
                  <div>{fmtPrice(p.basePriceUsd)}</div>
                  <div className={cx("text-xs", vs(p) != null && Math.abs(vs(p)!) > 500 ? "text-caution" : "text-muted")}>{vs(p) == null ? "–" : `${vs(p)! > 0 ? "+" : ""}${vs(p)} bps`}</div>
                </td>
                <td className="num px-2 text-right">{usd(p.reserveUsd)}</td>
                <td className="num px-2 text-right"><div>{usd(p.volumeUsd.h24)}</div><div className="text-xs text-muted">{p.txCount.h1} trades 1h</div></td>
                <td className="px-2 text-[13px]"><Freshness p={p} now={now} /></td>
                <td className="px-2"><Availability p={p} /></td>
                <td className="px-3 text-right"><PickButtons p={p} buy={buy} sell={sell} onPick={onPick} symbol={symbol} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-line lg:hidden">
        {!pools && Array.from({ length: 4 }, (_, i) => <li key={i} className="p-4"><Skeleton className="h-16 w-full" /></li>)}
        {pools?.map((p) => (
          <li key={p.address} className={cx("space-y-2 p-4 transition-colors duration-150", legOf(p) && "bg-accent-soft/30", edge(p))}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1"><p className="font-medium">{p.dexName} <span className="text-[13px] font-normal text-muted">{pair(p)}</span>{legTag(p)}</p><div className="text-muted"><Address value={p.address} /></div></div>
              <div className="text-right"><p className="num font-semibold">{fmtPrice(p.basePriceUsd)}</p><p className="num text-xs text-muted">{vs(p) == null ? "" : `${vs(p)! > 0 ? "+" : ""}${vs(p)} bps vs median`}</p></div>
            </div>
            <div className="num flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"><span>Liq <b className="font-medium text-ink">{usd(p.reserveUsd)}</b></span><span>Vol 24h <b className="font-medium text-ink">{usd(p.volumeUsd.h24)}</b></span><span className="text-[13px]"><Freshness p={p} now={now} /></span></div>
            <div className="flex flex-wrap items-center justify-between gap-2"><Availability p={p} /><PickButtons p={p} buy={buy} sell={sell} onPick={onPick} symbol={symbol} /></div>
          </li>
        ))}
      </ul>
      {pools && pools.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted">CoinGecko lists no pools where this token is the base asset.</p>}

      <p className="border-t border-line bg-surface-2 px-4 py-2.5 text-xs text-muted">
        On-chain pool data from <a className="font-medium underline hover:text-ink" href={attributionLinks?.geckoterminal ?? "https://www.geckoterminal.com"} target="_blank" rel="noreferrer">GeckoTerminal</a> via the <a className="font-medium underline hover:text-ink" href={attributionLinks?.coingecko ?? "https://www.coingecko.com/en/api"} target="_blank" rel="noreferrer">CoinGecko API</a>. Prices are last-trade prices; the 8 most active pools are checked for freshness.
      </p>
    </div>
  );
}
