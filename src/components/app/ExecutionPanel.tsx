"use client";
import { useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { AlertTriangle, ArrowDownUp, CheckCircle2, ChevronRight, Circle, Loader2, MinusCircle, RefreshCw, XCircle } from "lucide-react";
import type { CompareResponse, PoolRow, QuoteResponse } from "@/lib/clientTypes";
import { apiError, FLAG, LEG_KIND, OUTCOME, reason } from "@/lib/copy";
import { fromRaw } from "@/lib/money";
import { Address, Button, cx, InfoTip, useNow } from "../ui";
import { outcomeView } from "../outcomes";

const PRESETS = ["100", "250", "1000", "5000"];
const SIZE_RE = /^\d{1,6}(\.\d{1,2})?$/; // identical to the server rule (tests/contract.test.ts)
const PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/* ---------- exact money formatting from raw integer strings (no floating point) ---------- */
const group3 = (i: string) => i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export function usdc(raw: string | null | undefined, frac = 2, signed = false) {
  if (raw == null) return "–";
  const neg = raw.startsWith("-");
  const [i, f = ""] = fromRaw(BigInt(neg ? raw.slice(1) : raw), 6, frac).split(".");
  return `${neg ? "−" : signed ? "+" : ""}$${group3(i)}.${f.padEnd(frac, "0")}`;
}
export function tokenAmt(raw: string | null | undefined, decimals: number | null) {
  if (raw == null) return "–";
  if (decimals == null) return `${group3(raw)} raw units`;
  const [i, f] = fromRaw(BigInt(raw), decimals, Math.min(decimals, 6)).split(".");
  return group3(i) + (f ? "." + f : "");
}
const bpsText = (b: number | null | undefined, signed = true) => (b == null ? "–" : `${signed && b > 0 ? "+" : ""}${b.toFixed(1)} bps`);

async function post<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("network"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `http_${r.status}`);
  return j as T;
}

type Run = { kind: "quote" | "compare"; startedAt: number } | null;

export default function ExecutionPanel({ mint, symbol, decimals, pools, quotable, loading, loadError, buy, sell, setBuy, setSell }: {
  mint: string; symbol: string; decimals: number | null; pools: PoolRow[]; quotable: PoolRow[]; loading: boolean; loadError?: string | null;
  buy: string; sell: string; setBuy: (a: string) => void; setSell: (a: string) => void;
}) {
  const { publicKey } = useWallet();
  const [size, setSize] = useState("250");
  const [manual, setManual] = useState("");
  const [useManual, setUseManual] = useState(false);
  const [run, setRun] = useState<Run>(null);
  // a result belongs to the inputs that produced it: changing pool or size hides it
  const inputsKey = `${buy}|${sell}|${size}`;
  const [out, setOut] = useState<{ key: string; err?: string; res?: QuoteResponse; cmp?: CompareResponse } | null>(null);
  const cur = out && out.key === inputsKey ? out : null;
  const err = cur?.err ?? null, res = cur?.res ?? null, cmp = cur?.cmp ?? null;

  const walletKey = publicKey?.toBase58() ?? null;
  const taker = useManual ? (PUBKEY_RE.test(manual.trim()) ? manual.trim() : null) : walletKey;
  const sizeOk = SIZE_RE.test(size) && Number(size) >= 10 && Number(size) <= 100000;
  const byAddr = useMemo(() => new Map(pools.map((p) => [p.address, p])), [pools]);
  const bp = byAddr.get(buy), sp = byAddr.get(sell);
  const warnings = [bp, sp].filter(Boolean).flatMap((p, i) => p!.flags.filter((f) => FLAG[f] && f !== "non_usdc_quote" && f !== "not_quotable").map((f) => `${i === 0 ? "Buy" : "Sell"} pool: ${FLAG[f].label.toLowerCase()}. ${FLAG[f].detail}`));
  const blocked = !taker ? (useManual ? "Enter a valid Solana address." : "Connect a wallet or use a public address.") : !sizeOk ? "Size must be between $10 and $100,000." : quotable.length < 1 ? "No quotable pools." : null;

  async function go(kind: "quote" | "compare") {
    if (!taker || blocked) return;
    const key = inputsKey;
    setRun({ kind, startedAt: Date.now() }); setOut(null);
    try {
      if (kind === "quote") setOut({ key, res: await post<QuoteResponse>("/api/quote", { mint, buyPool: buy, sellPool: sell, sizeUsd: size, taker }) });
      else setOut({ key, cmp: await post<CompareResponse>("/api/compare", { mint, pools: quotable.slice(0, 3).map((p) => p.address), sizeUsd: size, taker }) });
    } catch (e) { setOut({ key, err: e instanceof Error ? e.message : "internal_error" }); }
    setRun(null);
  }

  const label = (p: PoolRow) => `${p.dexName} · ${p.address.slice(0, 4)}…${p.address.slice(-4)} · liq $${Math.round(p.reserveUsd ?? 0).toLocaleString("en-US")}`;
  const select = "mt-1 h-10 w-full rounded-lg border border-exec-line bg-exec-2 px-3 text-[13px] text-exec-ink outline-none transition-colors duration-150 hover:border-exec-muted/60 focus:border-accent-bright disabled:opacity-50";

  return (
    <div data-spot="card" className="exec relative overflow-hidden rounded-2xl bg-exec text-exec-ink shadow-[0_24px_60px_-30px_rgba(18,36,33,.6)]">
      <div className="border-b border-exec-line px-5 py-4">
        <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-accent-bright">2 · Verify the trade</p>
        <h2 className="mt-1 text-lg font-semibold tracking-tight">Buy in one pool, sell in another</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-exec-muted">Live Jupiter quotes for both legs. The sell leg uses the exact token amount the buy leg returns.</p>
      </div>

      <div className="space-y-4 px-5 py-4">
        {loadError && !loading && quotable.length === 0 && (
          <p role="status" className="rounded-lg border border-warn/40 bg-exec-2 px-3 py-2 text-[13px] text-exec-muted">Pools could not be loaded, so nothing can be verified yet. Retry loading the pools; this does not mean the token has no quotable pool.</p>
        )}
        {!loadError && quotable.length < 2 && !loading && (
          <p className="rounded-lg border border-exec-line bg-exec-2 px-3 py-2 text-[13px] text-exec-muted">
            {quotable.length === 0 ? "No pool of this token is USDC-paired on a DEX Jupiter can target, so nothing can be verified." : "Only one quotable pool: you can test a round trip through it, but there is no second pool to compare."}
          </p>
        )}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-exec-muted"><Step n={1} /> Buy {symbol} on
            <span className="relative block"><select className={select} value={buy} onChange={(e) => setBuy(e.target.value)} disabled={!quotable.length}>{quotable.map((p) => <option key={p.address} value={p.address}>{label(p)}</option>)}</select>{buy && <span key={buy} aria-hidden className="ps-flash-bg pointer-events-none absolute inset-x-0 bottom-0 top-1 rounded-lg" />}</span>
          </label>
          <div className="flex items-center gap-2" aria-hidden={false}>
            <span className="h-px flex-1 bg-exec-line" />
            <button type="button" onClick={() => { setBuy(sell); setSell(buy); }} disabled={!quotable.length} aria-label="Swap buy and sell pools"
              className="group inline-flex items-center gap-1 rounded-full border border-exec-line bg-exec-3 px-2.5 py-1 text-[11px] text-exec-muted transition-colors duration-150 hover:border-exec-muted hover:text-exec-ink active:scale-95"><ArrowDownUp className="h-3 w-3 transition-transform duration-200 group-hover:rotate-180" aria-hidden /> Swap</button>
            <span className="h-px flex-1 bg-exec-line" />
          </div>
          <label className="block text-xs font-medium text-exec-muted"><Step n={2} /> Sell {symbol} on
            <span className="relative block"><select className={select} value={sell} onChange={(e) => setSell(e.target.value)} disabled={!quotable.length}>{quotable.map((p) => <option key={p.address} value={p.address}>{label(p)}</option>)}</select>{sell && <span key={sell} aria-hidden className="ps-flash-bg pointer-events-none absolute inset-x-0 bottom-0 top-1 rounded-lg" />}</span>
          </label>
        </div>
        {buy && buy === sell && <p className="text-xs text-exec-muted">Same pool for both legs: this measures a round trip through one pool (its fees and price impact).</p>}

        <div>
          <label htmlFor="size" className="text-xs font-medium text-exec-muted"><Step n={3} /> Trade size</label>
          <div className="mt-1 grid grid-cols-4 gap-1.5">
            <div className={cx("col-span-4 flex h-10 items-center rounded-lg border bg-exec-2 px-3", sizeOk ? "border-exec-line focus-within:border-accent-bright" : "border-error-d")}>
              <span className="text-exec-muted">$</span>
              <input id="size" value={size} onChange={(e) => setSize(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" aria-invalid={!sizeOk} aria-describedby="size-help"
                className="num ml-1 w-full bg-transparent text-sm text-exec-ink outline-none" />
              <span className="text-xs text-exec-muted">USDC</span>
            </div>
            {PRESETS.map((p) => (
              <button key={p} type="button" onClick={() => setSize(p)} aria-pressed={size === p}
                className={cx("h-9 rounded-lg border px-1 text-[13px] font-medium transition-[background-color,border-color,color,scale] duration-150 active:scale-95", size === p ? "border-accent-bright bg-accent-bright/10 text-accent-bright" : "border-exec-line text-exec-muted hover:border-exec-muted/60 hover:text-exec-ink")}>${Number(p).toLocaleString("en-US")}</button>
            ))}
          </div>
          <p id="size-help" className={cx("mt-1 text-[11.5px]", sizeOk ? "text-exec-muted" : "text-error-d")}>Between $10 and $100,000, up to 2 decimals.</p>
        </div>

        <div>
          <p className="text-xs font-medium text-exec-muted"><Step n={4} /> Quote as <InfoTip dark text="Jupiter builds a quote for a specific taker address. Only the public key is used. Nothing is signed, sent or executed, and no funds move." /></p>
          {!useManual ? (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {walletKey ? <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-exec-line bg-exec-2 px-3 text-[13px]"><CheckCircle2 className="h-4 w-4 text-accent-bright" aria-hidden />Wallet <Address value={walletKey} dark /></span> : <WalletMultiButton />}
              <button type="button" onClick={() => setUseManual(true)} className="text-xs text-exec-muted underline hover:text-exec-ink">or use a public address</button>
            </div>
          ) : (
            <div className="mt-1">
              <div className="flex gap-1.5">
                <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Any Solana address (public key)" aria-label="Solana public address used as quote taker" spellCheck={false}
                  className={cx("h-10 w-full rounded-lg border bg-exec-2 px-3 font-mono text-xs text-exec-ink outline-none placeholder:font-sans placeholder:text-exec-muted", !manual || PUBKEY_RE.test(manual.trim()) ? "border-exec-line focus:border-accent-bright" : "border-error-d")} />
                <button type="button" onClick={() => setUseManual(false)} className="shrink-0 text-xs text-exec-muted underline hover:text-exec-ink">use wallet</button>
              </div>
              <p className="mt-1 text-[11.5px] text-exec-muted">Read-only: a public key is enough to request a quote.</p>
            </div>
          )}
        </div>

        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-caution-d-line/60 bg-caution-d-bg/60 px-3 py-2 text-[12.5px] text-caution-d">
            {warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{w}</li>)}
          </ul>
        )}

        <div className="grid gap-2 pt-1">
          <Button variant="exec" size="lg" className="w-full" onClick={() => go("quote")} disabled={!!blocked || !!run}>
            {run?.kind === "quote" ? <><Loader2 className="ps-spin h-4 w-4" aria-hidden /> Getting live quotes…</> : "Get live quotes"}
          </Button>
          <Button variant="exec-ghost" size="md" className="w-full" onClick={() => go("compare")} disabled={!!blocked || !!run}
            title="Buy and sell back through the SAME pool, for the 3 most liquid quotable pools: how much of each pool's liquidity is tradeable at this size">
            {run?.kind === "compare" ? <><Loader2 className="ps-spin h-4 w-4" aria-hidden /> Testing…</> : "Round-trip test: 3 most liquid pools"}
          </Button>
        </div>
        {blocked && !run && <p className="text-xs text-exec-muted">{blocked}</p>}
      </div>

      <div aria-live="polite" className="border-t border-exec-line">
        {run && <Waiting run={run} />}
        {err && !run && (
          <div className="ps-enter m-5 rounded-xl border border-error-d-line/70 bg-error-d-bg/60 p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold text-error-d"><XCircle className="h-4 w-4" aria-hidden />The quote request failed.</p>
            <p className="mt-1 text-[13px] text-exec-ink/80">{apiError(err)}</p>
            <Button variant="exec-ghost" size="sm" className="mt-3" onClick={() => go("quote")} disabled={!!blocked}><RefreshCw className="h-3.5 w-3.5" aria-hidden /> Try again</Button>
          </div>
        )}
        {res && !run && <QuoteResult r={res} symbol={symbol} decimals={decimals} onRequote={() => go("quote")} />}
        {cmp && !run && (
          <div className="ps-enter space-y-3 p-5">
            <p className="text-sm font-semibold">Round trip through each pool <span className="font-normal text-exec-muted">· buy and sell back in the same pool</span></p>
            {cmp.results.map((r, i) => (
              <details key={r.buyPool} className="ps-acc group overflow-hidden rounded-xl border border-exec-line bg-exec-2" open={i === 0}>
                <summary className="flex items-center gap-2 px-4 py-3 text-[13px] transition-colors duration-150 hover:bg-white/[.03]">
                  <ChevronRight className="ps-chevron h-4 w-4 text-exec-muted" aria-hidden />
                  <span className="font-medium">{byAddr.get(r.buyPool)?.dexName ?? "Pool"}</span><span className="font-mono text-xs text-exec-muted">{r.buyPool.slice(0, 4)}…{r.buyPool.slice(-4)}</span>
                  <span className="ml-auto"><OutcomePill state={r.evaluation.state} /></span>
                  {r.evaluation.state !== "unverified" && <span className="num w-24 text-right">{bpsText(r.evaluation.netPnlBps)}</span>}
                </summary>
                <div className="ps-details-body border-t border-exec-line"><QuoteResult r={r} symbol={symbol} decimals={decimals} compact /></div>
              </details>
            ))}
          </div>
        )}
        {!run && !res && !cmp && !err && (
          <p className="px-5 py-4 text-[12.5px] leading-relaxed text-exec-muted">Results appear here: verified positive, not profitable, or unverified, with the reason. Quotes expire after about 30 seconds.</p>
        )}
      </div>
    </div>
  );
}

const Step = ({ n }: { n: number }) => <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-exec-3 text-[10px] font-semibold text-accent-bright">{n}</span>;

const STAGES = ["Requesting buy quote", "Verifying buy pool", "Requesting sell quote", "Verifying sell pool", "Calculating the result"];

/**
 * While the single server request is in flight we only know that it is running, so every stage is shown as queued and
 * none is ticked early. Stages resolve from the response, in order, once it arrives.
 */
function Waiting({ run }: { run: NonNullable<Run> }) {
  const now = useNow(500);
  const s = Math.max(0, Math.floor((now - run.startedAt) / 1000));
  return (
    <div className="ps-fade space-y-3 p-5" role="status">
      <p className="flex items-center gap-2 text-sm font-medium"><Loader2 className="ps-spin h-4 w-4 text-accent-bright" aria-hidden />
        {run.kind === "quote" ? "Waiting for Jupiter quotes" : "Testing round trips"} <span className="num ml-auto font-mono text-xs text-exec-muted">{s}s</span></p>
      <div className="ps-progress h-1 rounded-full bg-exec-3" aria-hidden><i className="bg-accent-bright/70" /></div>
      {run.kind === "quote" && (
        <ol className="space-y-1.5 text-[13px] text-exec-muted" aria-label="Verification stages">
          {STAGES.map((t, i) => (
            <li key={t} className="flex items-center gap-2"><Circle className={cx("h-3.5 w-3.5", i === 0 ? "ps-pulse text-accent-bright" : "opacity-50")} aria-hidden />{t}
              <span className="ml-auto font-mono text-[10.5px] uppercase tracking-wide opacity-60">{i === 0 ? "running" : "queued"}</span></li>
          ))}
        </ol>
      )}
      <p className="text-xs leading-relaxed text-exec-muted">{s >= 20 ? "Still waiting. Jupiter's free tier allows about one request every two seconds and other checks may be ahead in the queue." : "Requests are queued to respect Jupiter's rate limit. This usually takes 5–30 seconds."} No stage is marked done until the server confirms it.</p>
    </div>
  );
}

function OutcomePill({ state }: { state: string }) {
  const o = OUTCOME[state as keyof typeof OUTCOME] ?? OUTCOME.unverified;
  const c = o.tone === "pos" ? "bg-gain-d-bg text-gain-d ring-1 ring-gain-d-line" : o.tone === "neg" ? "bg-loss-d-bg text-loss-d ring-1 ring-loss-d-line" : "bg-caution-d-bg text-caution-d ring-1 ring-caution-d-line";
  const I = outcomeView(state).icon;
  return <span className={cx("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold", c)}><I className="h-3 w-3" aria-hidden />{o.label}</span>;
}

type StageState = "ok" | "fail" | "warn" | "skip";
function stagesFrom(r: QuoteResponse, symbol: string, decimals: number | null): { t: string; s: StageState; note: string }[] {
  const id = (leg: QuoteResponse["buy"]) => (leg && leg.ok ? leg.quote.identity.status : null);
  const leg = (l: QuoteResponse["buy"], out: (q: NonNullable<Extract<QuoteResponse["buy"], { ok: true }>>["quote"]) => string): { s: StageState; note: string } =>
    !l ? { s: "skip", note: "Not requested: this pool cannot be quoted" } : l.ok ? { s: "ok", note: out(l.quote) } : { s: l.kind === "skipped" ? "skip" : "fail", note: LEG_KIND[l.kind] ?? l.kind };
  const ver = (l: QuoteResponse["buy"]): { s: StageState; note: string } => {
    const st = id(l);
    return st === "pool-exact" ? { s: "ok", note: "Route goes 100% through the selected pool" } : st ? { s: "fail", note: st === "dex-restricted" ? "Route is not proven to use this pool (rejected)" : "Pool identity unverified" } : { s: "skip", note: "No quote to verify" };
  };
  const b = leg(r.buy, (q) => `${tokenAmt(q.outAmount, decimals)} ${symbol} via ${q.dexLabel}`);
  const sl = leg(r.sell, (q) => `${usdc(q.outAmount)} back via ${q.dexLabel}`);
  const e = r.evaluation.state;
  return [
    { t: STAGES[0], ...b }, { t: STAGES[1], ...ver(r.buy) }, { t: STAGES[2], ...sl }, { t: STAGES[3], ...ver(r.sell) },
    { t: STAGES[4], s: e === "unverified" ? "warn" : "ok", note: OUTCOME[e].label },
  ];
}
const StageIcon = ({ s }: { s: StageState }) => s === "ok" ? <CheckCircle2 className="h-4 w-4 text-accent-bright" aria-hidden /> : s === "fail" ? <XCircle className="h-4 w-4 text-error-d" aria-hidden /> : s === "warn" ? <AlertTriangle className="h-4 w-4 text-caution-d" aria-hidden /> : <MinusCircle className="h-4 w-4 text-exec-muted" aria-hidden />;

export function QuoteResult({ r, symbol, decimals, onRequote, compact = false }: { r: QuoteResponse; symbol: string; decimals: number | null; onRequote?: () => void; compact?: boolean }) {
  const e = r.evaluation;
  const o = OUTCOME[e.state];
  const now = useNow(1000);
  const left = Math.round((r.quotedAt + r.quoteTtlMs - now) / 1000);
  const verified = e.state !== "unverified";
  const buy = r.buy?.ok ? r.buy.quote : null, sell = r.sell?.ok ? r.sell.quote : null;
  const band = o.tone === "pos" ? "border-gain-d-line bg-gain-d-bg" : o.tone === "neg" ? "border-loss-d-line bg-loss-d-bg" : "border-caution-d-line bg-caution-d-bg";
  const head = o.tone === "pos" ? "text-gain-d" : o.tone === "neg" ? "text-loss-d" : "text-caution-d";
  const OutcomeIcon = outcomeView(e.state).icon;

  return (
    <div className={cx("ps-enter space-y-4", compact ? "p-4" : "p-5")}>
      {!compact && (
        <ol className="ps-stagger space-y-1.5 text-[13px]" aria-label="Verification steps">
          {stagesFrom(r, symbol, decimals).map((x, i) => (
            <li key={x.t} style={{ ["--i" as string]: i }} className="flex items-start gap-2"><StageIcon s={x.s} /><span className="min-w-0"><span className="text-exec-ink">{x.t}</span> <span className="text-exec-muted">· {x.note}</span></span></li>
          ))}
        </ol>
      )}

      <div className={cx("ps-enter rounded-xl border p-4 [animation-delay:150ms]", band)}>
        <div className="flex flex-wrap items-center gap-2">
          <p className={cx("flex items-center gap-2 text-lg font-semibold tracking-tight", head)}><OutcomeIcon className="h-5 w-5" aria-hidden />{o.label}</p>
          <span className="ml-auto">
            {left > 0 ? <span className="num rounded-md bg-black/20 px-2 py-0.5 text-xs text-exec-muted">quote valid ~{left}s</span>
              : onRequote ? <button type="button" onClick={onRequote} className="inline-flex items-center gap-1 rounded-md bg-black/25 px-2 py-0.5 text-xs font-semibold text-exec-ink hover:bg-black/40"><RefreshCw className="h-3 w-3" aria-hidden /> Expired · re-quote</button>
              : <span className="rounded-md bg-black/20 px-2 py-0.5 text-xs text-exec-muted">expired</span>}
          </span>
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-exec-ink/85">{o.lead}</p>
        {e.reasons.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {e.reasons.map((c) => <li key={c} className="text-[13px]"><span className="font-semibold text-exec-ink">{reason(c).title}.</span> <span className="text-exec-ink/75">{reason(c).detail}</span></li>)}
          </ul>
        )}
      </div>

      {buy && sell && verified && (
        <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-stretch gap-1.5 text-center">
          <Flow k="You pay" v={usdc(e.inputRaw)} sub="USDC" />
          <Arrow />
          <Flow k="Buy leg" v={tokenAmt(buy.outAmount, decimals)} sub={`${symbol} · ${buy.dexLabel}`} />
          <Arrow />
          <Flow k="Sell leg" v={usdc(sell.outAmount)} sub={`USDC · ${sell.dexLabel}`} />
        </div>
      )}

      {verified ? (
        <dl className="space-y-1.5 rounded-xl border border-exec-line bg-exec-2 p-4 text-[13px]">
          <Line k="Quoted round trip" tip="USDC back minus USDC in. Pool fees and price impact are already inside both quoted amounts and are not deducted again." v={`${usdc(e.quotedPnlRaw, 4, true)}`} sub={bpsText(e.quotedPnlBps)} />
          <Line k="Network cost (estimate)" tip={e.networkCost?.assumptions.join(" ") ?? "Estimated separately from the quotes."} v={e.networkCost ? `−${usdc(e.networkCost.usdcRaw, 4)}` : "–"} />
          <div className="my-1 border-t border-exec-line" />
          <Line strong k="Estimated result" v={usdc(e.netPnlRaw, 4, true)} sub={bpsText(e.netPnlBps)} tone={e.netPnlRaw == null ? undefined : e.netPnlRaw.startsWith("-") || e.netPnlRaw === "0" ? "neg" : "pos"} />
          <Line k="Worst case at slippage limit" tip="If the sell leg fills at its minimum output (0.5% slippage limit) and the buy fills as quoted." v={usdc(e.worstCasePnlRaw, 4, true)} />
        </dl>
      ) : (
        <p className="rounded-xl border border-exec-line bg-exec-2 p-4 text-[13px] text-exec-muted">No result is calculated for an unverified quote. Any partial amounts are listed in the technical evidence below.</p>
      )}

      {!compact && <p className="text-[11.5px] leading-relaxed text-exec-muted">{o.caveat}</p>}
      <Evidence r={r} decimals={decimals} />
      {!compact && r.disclosures?.length > 0 && (
        <ul className="space-y-1 border-t border-exec-line pt-3 text-[11.5px] leading-relaxed text-exec-muted">{r.disclosures.map((d) => <li key={d}>• {d}</li>)}</ul>
      )}
    </div>
  );
}

const Flow = ({ k, v, sub }: { k: string; v: string; sub: string }) => (
  <div className="min-w-0 rounded-xl border border-exec-line bg-exec-2 px-2 py-3">
    <p className="truncate text-[10.5px] uppercase tracking-[.06em] text-exec-muted" title={k}>{k}</p>
    <p className="num mt-1 truncate font-mono text-[13px] font-semibold text-exec-ink" title={v}>{v}</p>
    <p className="break-words text-[11px] leading-snug text-exec-muted" title={sub}>{sub}</p>
  </div>
);
const Arrow = () => <span aria-hidden className="flex items-center text-exec-muted"><ChevronRight className="h-4 w-4" /></span>;
const Line = ({ k, v, sub, tip, strong, tone }: { k: string; v: string; sub?: string; tip?: string; strong?: boolean; tone?: "pos" | "neg" }) => (
  <div className="flex items-baseline gap-2">
    <dt className={cx("flex items-center gap-1", strong ? "font-semibold text-exec-ink" : "text-exec-muted")}>{k}{tip && <InfoTip dark text={tip} />}</dt>
    <dd className={cx("num ml-auto text-right font-mono", strong && "text-[15px] font-semibold", tone === "pos" ? "text-gain-d" : tone === "neg" ? "text-loss-d" : "text-exec-ink")}>{v}{sub && <span className="ml-2 text-xs font-normal text-exec-muted">{sub}</span>}</dd>
  </div>
);

function Evidence({ r, decimals }: { r: QuoteResponse; decimals: number | null }) {
  const e = r.evaluation;
  const legs = [["Buy leg", r.buy], ["Sell leg", r.sell]] as const;
  const t = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC") : "–");
  return (
    <details className="ps-acc group rounded-xl border border-exec-line">
      <summary className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-medium text-exec-muted transition-colors duration-150 hover:bg-white/[.03] hover:text-exec-ink">
        <ChevronRight className="ps-chevron h-4 w-4" aria-hidden /> Technical evidence <span className="ml-auto font-mono text-[10.5px] opacity-60 group-open:hidden">route · amm keys · raw amounts</span>
      </summary>
      <div className="ps-details-body space-y-3 border-t border-exec-line px-4 py-3 font-mono text-[11.5px] leading-relaxed text-exec-muted">
        <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <span>state</span><span className="text-exec-ink">{e.state}{e.reasons.length ? ` · ${e.reasons.join(", ")}` : ""}</span>
          <span>buy pool</span><span className="break-all text-exec-ink">{r.buyPool}</span>
          <span>sell pool</span><span className="break-all text-exec-ink">{r.sellPool}</span>
          <span>quoted at</span><span className="text-exec-ink">{t(r.quotedAt)} (ttl {Math.round(r.quoteTtlMs / 1000)}s)</span>
          <span>freshness</span><span className="text-exec-ink">buy {r.freshness.buyStatus ?? "–"} ({t(r.freshness.buyLastTradeMs)}) · sell {r.freshness.sellStatus ?? "–"} ({t(r.freshness.sellLastTradeMs)})</span>
          <span>input raw</span><span className="text-exec-ink">{e.inputRaw} (USDC, 6 dp)</span>
          <span>token raw</span><span className="text-exec-ink">{e.tokenRaw ?? "–"}{decimals != null ? ` (${decimals} dp)` : ""}</span>
          <span>sell out raw</span><span className="text-exec-ink">{e.sellOutRaw ?? "–"}</span>
          <span>quoted pnl raw</span><span className="text-exec-ink">{e.quotedPnlRaw ?? "–"}</span>
          {e.networkCost && <><span>network cost</span><span className="text-exec-ink">{e.networkCost.lamports} lamports = {e.networkCost.usdcRaw} USDC raw @ SOL ${e.networkCost.solUsd}</span></>}
          <span>net pnl raw</span><span className="text-exec-ink">{e.netPnlRaw ?? "–"}</span>
          <span>worst case raw</span><span className="text-exec-ink">{e.worstCasePnlRaw ?? "–"}</span>
        </div>
        {e.messages.length > 0 && <ul>{e.messages.map((m) => <li key={m}>· {m}</li>)}</ul>}
        {legs.map(([name, l]) => (
          <div key={name}>
            <p className="font-sans text-xs font-semibold text-exec-ink">{name}</p>
            {!l ? <p>not requested</p> : !l.ok ? <p>{l.kind}: {l.message}</p> : (
              <div className="space-y-1">
                <p>in {l.quote.inAmount} · out {l.quote.outAmount} · min out {l.quote.minOutAmount} · impact {(Number(l.quote.priceImpactPct) * 100).toFixed(4)}% · identity {l.quote.identity.status}</p>
                <table className="w-full"><thead><tr className="text-left"><th className="font-normal">hop</th><th className="font-normal">amm key</th><th className="text-right font-normal">share</th></tr></thead>
                  <tbody>{l.quote.route.map((h, i) => <tr key={i}><td className="pr-2">{i + 1}. {h.label}</td><td className="break-all text-exec-ink">{h.ammKey}</td><td className="text-right">{h.percent}%</td></tr>)}</tbody></table>
                <p>probes: {l.quote.attempts.map((a) => `maxAccounts ${a.maxAccounts ?? "none"} → ${a.error ?? a.identity}`).join("; ")}</p>
                {l.quote.identity.reasons.length > 0 && <p>identity notes: {l.quote.identity.reasons.join("; ")}</p>}
              </div>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
