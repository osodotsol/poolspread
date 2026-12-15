"use client";
import { AlertTriangle, Info, KeyRound, RefreshCw, ShieldCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { RiskResponse } from "@/lib/clientTypes";
import { apiError, EXTENSION } from "@/lib/copy";
import { fromRaw } from "@/lib/money";
import { Address, Button, cx, Notice, Skeleton, Tag } from "../ui";

type State = { data: RiskResponse | null; err: string | null; loading: boolean };
type Level = "attention" | "notice" | "info";
/** Findings are grouped by level so the eye lands on what needs attention first. */
const GROUPS: { level: Level; label: string; hint: string; icon: LucideIcon; rail: string; badge: string }[] = [
  { level: "attention", label: "Needs attention", hint: "Capabilities that can directly affect holders or trades.", icon: AlertTriangle, rail: "bg-caution", badge: "bg-caution-soft text-caution ring-caution/20" },
  { level: "notice", label: "Issuer controls", hint: "Permissions an issuer keeps. Common for regulated and tokenized assets.", icon: KeyRound, rail: "bg-info", badge: "bg-info-soft text-info ring-info/20" },
  { level: "info", label: "Good to know", hint: "Context with no direct effect on a trade.", icon: Info, rail: "bg-line", badge: "bg-ink/[.04] text-muted ring-line" },
];
/** The server appends this sentence to every issuer-controlled finding. It is shown once instead of on every row. */
const ISSUER_NOTE = "Issuer-controlled permissions are common for regulated and tokenized assets. They are not evidence of misconduct, but they mean holders depend on the issuer.";
const B58 = /([1-9A-HJ-NP-Za-km-z]{32,44})/;
/** Render a finding's text with on-chain addresses as short, copyable chips instead of 44-character strings. */
function Detail({ text }: { text: string }) {
  const parts = text.replace(ISSUER_NOTE, "").trim().split(B58);
  return <>{parts.map((p, i) => (i % 2 === 1
    ? <Address key={i} value={p} className="mx-0.5 rounded-md bg-ink/[.05] px-1.5 py-px align-baseline text-ink" />
    : <span key={i}>{p}</span>))}</>;
}
const group3 = (i: string) => i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

export default function RiskPanel({ state, onRetry, symbol }: { state: State; onRetry: () => void; symbol: string }) {
  const r = state.data?.report;
  return (
    <div className="space-y-3">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-accent">3 · Understand the token</p>
        <h2 id="risk-h" className="mt-1 scroll-mt-32 text-lg font-semibold tracking-tight">{symbol} permissions and risk context</h2>
        <p className="mt-1 max-w-2xl text-[13px] text-muted">What the token&apos;s issuer can still do, read directly from the mint account. An active permission is a capability, not evidence of wrongdoing.</p>
      </div>

      {state.err ? (
        <Notice tone="neg" title="Token inspection unavailable." action={<Button variant="secondary" size="sm" onClick={onRetry}><RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry</Button>}>
          {state.err === "not_a_token_mint" ? apiError(state.err) : "The Solana RPC request failed. No permission data is shown rather than guessing."}
        </Notice>
      ) : !r ? (
        <div className="space-y-2 rounded-2xl border border-line bg-surface p-4" aria-busy="true"><Skeleton className="h-4 w-48" /><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
      ) : (
        <div data-spot="card" className="relative overflow-hidden rounded-2xl border border-line bg-surface">
          <dl className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
            <Fact k="Token program" v={r.program === "token-2022" ? "Token-2022" : "SPL Token"} />
            <Fact k="Decimals" v={String(r.decimals)} />
            <Fact k="Supply" v={(() => { const [i, f] = fromRaw(BigInt(r.supplyRaw), r.decimals, 2).split("."); return group3(i) + (f ? "." + f : ""); })()} />
            <Fact k="Extensions" v={r.program === "token-2022" ? String(r.extensions.length) : "n/a"} />
          </dl>

          <div className="grid gap-px border-t border-line bg-line sm:grid-cols-2">
            <Authority title="Mint authority" addr={r.mintAuthority} active="Can create new supply." revoked="Revoked: no one can create new supply." />
            <Authority title="Freeze authority" addr={r.freezeAuthority} active="Can freeze individual token accounts." revoked="Revoked: no one can freeze accounts." />
          </div>

          {r.findings.length > 0 && (
            <div className="border-t border-line">
              {r.findings.some((f) => f.detail.includes(ISSUER_NOTE)) && (
                <p className="flex items-start gap-2 bg-surface-2 px-4 py-2.5 text-xs leading-relaxed text-muted">
                  <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />{ISSUER_NOTE}
                </p>
              )}
              {GROUPS.map((g) => {
                const items = r.findings.filter((f) => f.level === g.level);
                if (!items.length) return null;
                const Icon = g.icon;
                return (
                  <section key={g.level} aria-label={g.label} className="border-t border-line first:border-t-0">
                    <header className="flex items-baseline gap-2 px-4 pb-1 pt-3.5">
                      <h3 className="text-[11px] font-semibold uppercase tracking-[.1em] text-ink">{g.label}</h3>
                      <span className="num text-[11px] text-muted">{items.length}</span>
                      <span className="hidden truncate text-xs text-muted sm:inline">· {g.hint}</span>
                    </header>
                    <ul>
                      {items.map((f) => (
                        <li key={f.id} className="group relative grid grid-cols-[auto_minmax(0,1fr)] gap-3 px-4 py-3 transition-colors duration-150 hover:bg-accent-soft/25">
                          <span aria-hidden className={cx("absolute inset-y-3 left-0 w-[3px] rounded-r-full", g.rail)} />
                          <span aria-hidden className={cx("grid h-7 w-7 place-items-center rounded-lg ring-1", g.badge)}><Icon className="h-3.5 w-3.5" /></span>
                          <div className="min-w-0 text-[13px]">
                            <p className="font-semibold leading-7">{f.title}</p>
                            <p className="break-words leading-relaxed text-muted"><Detail text={f.detail} /></p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}

          {r.extensions.length > 0 && (
            <div className="border-t border-line px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-[.06em] text-muted">Token-2022 extensions on this mint</p>
              <ul className="mt-2.5 grid gap-2 text-[13px] sm:grid-cols-2">
                {r.extensions.map((x) => <li key={x} className="rounded-lg border border-line bg-surface-2/60 px-3 py-2"><span className="font-mono text-xs font-medium text-ink">{x}</span><span className="mt-0.5 block text-xs leading-relaxed text-muted">{EXTENSION[x] ?? "Extension present."}</span></li>)}
              </ul>
              <p className="mt-2 text-xs text-muted">An extension being present does not mean it is in use; the findings above say which are active.</p>
            </div>
          )}

          <div className="border-t border-line px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-[.06em] text-muted">Holder concentration</p>
            {r.holders ? (
              <>
                <p className="num mt-1 text-[13px]">Largest account {(r.holders.top1Bps / 100).toFixed(1)}% · top 5 {(r.holders.top5Bps / 100).toFixed(1)}% · top 10 {(r.holders.top10Bps / 100).toFixed(1)}% of supply</p>
                <table className="mt-2 w-full text-[13px]"><thead className="text-left text-xs text-muted"><tr><th scope="col" className="font-normal">Token account</th><th scope="col" className="text-right font-normal">Share</th><th scope="col" className="pl-3 font-normal">Owner type</th></tr></thead>
                  <tbody>{r.holders.rows.slice(0, 5).map((h) => (
                    <tr key={h.address} className="border-t border-line"><td className="py-1"><Address value={h.address} /></td><td className="num text-right">{(h.pctOfSupplyBps / 100).toFixed(2)}%</td><td className="pl-3 text-muted">{h.programControlled ? "Program-controlled" : h.programControlled === false ? "Wallet" : "Unknown"}</td></tr>
                  ))}</tbody></table>
                <p className="mt-1 text-xs text-muted">{r.holders.note}</p>
              </>
            ) : (
              <p className="mt-1 text-[13px] text-muted">Unavailable. The connected Solana RPC did not return the largest token accounts (the public endpoint limits this request), so no concentration figures are shown.</p>
            )}
          </div>

          <p className="flex items-center gap-1.5 border-t border-line bg-surface-2 px-4 py-2.5 text-xs text-muted"><ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Source: Solana mainnet RPC (mint account). Informational, neutral, not a security audit.</p>
        </div>
      )}
    </div>
  );
}

const Fact = ({ k, v }: { k: string; v: string }) => <div className="bg-surface px-4 py-3"><dt className="text-xs text-muted">{k}</dt><dd className="num mt-0.5 font-semibold">{v}</dd></div>;
function Authority({ title, addr, active, revoked }: { title: string; addr: string | null; active: string; revoked: string }) {
  return (
    <div className="bg-surface px-4 py-3 text-[13px]">
      <div className="flex items-center gap-2"><span className="font-semibold">{title}</span><Tag tone={addr ? "info" : "pos"}>{addr ? "Active" : "Revoked"}</Tag></div>
      <p className={cx("mt-1", "text-muted")}>{addr ? active : revoked}</p>
      {addr && <div className="mt-1 text-muted">Held by <Address value={addr} /></div>}
    </div>
  );
}
