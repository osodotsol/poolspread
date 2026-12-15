"use client";
import { RefreshCw } from "lucide-react";
import type { ScanIssue } from "@/lib/clientTypes";
import { apiError, ISSUE_CODE, ISSUE_STAGE } from "@/lib/copy";
import { Button, Notice, ageText, useNow } from "../ui";
import type { ScanState } from "./Workspace";
type ScanFailure = NonNullable<ScanState["failure"]>;

/** Group issues as "pool lookups: rate limit reached (2)". */
function summarize(issues: ScanIssue[]) {
  const m = new Map<string, { stage: string; code: string; n: number; mints: string[] }>();
  for (const i of issues) {
    const k = `${i.stage}|${i.code}`;
    const e = m.get(k) ?? { stage: i.stage, code: i.code, n: 0, mints: [] };
    e.n += 1; if (i.mint) e.mints.push(i.mint);
    m.set(k, e);
  }
  return [...m.values()];
}

function IssueList({ issues }: { issues: ScanIssue[] }) {
  const groups = summarize(issues);
  return (
    <ul className="mt-1 space-y-0.5">
      {groups.map((g) => (
        <li key={`${g.stage}${g.code}`}>
          <span className="font-medium">{ISSUE_STAGE[g.stage] ?? g.stage}</span>: {ISSUE_CODE[g.code] ?? g.code}{g.n > 1 ? ` (${g.n})` : ""}
          {g.mints.length > 0 && (
            <details className="inline-block align-top">
              <summary className="ml-2 text-xs text-muted underline">which tokens</summary>
              <span className="ps-details-body block font-mono text-[11px] text-muted">{g.mints.join(", ")}</span>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function ScanStatus({ state, onRetry }: { state: ScanState; onRetry: () => void }) {
  const now = useNow(1000);
  const f = state.failure;
  const wait = f?.retryAfterS && now ? Math.max(0, Math.ceil((f.at + f.retryAfterS * 1000 - now) / 1000)) : 0;
  const retry = (
    <Button variant="secondary" size="sm" onClick={onRetry} disabled={wait > 0 || state.refreshing}>
      <RefreshCw className="h-3.5 w-3.5" aria-hidden /> {wait > 0 ? `Retry in ${wait}s` : "Retry scan"}
    </Button>
  );

  // a refresh failed but an earlier successful scan is still shown
  if (f && state.data) {
    return (
      <Notice tone="warn" live title="The latest refresh failed. Showing the previous scan." action={retry}>
        {apiError(f.code)} {f.body.issues?.length ? <IssueList issues={f.body.issues} /> : null}
      </Notice>
    );
  }
  if (f) {
    return (
      <Notice tone="neg" live title="Scan failed. No token data could be loaded." action={retry}>
        {apiError(f.code)}
        {f.body.issues?.length ? <IssueList issues={f.body.issues} /> : null}
      </Notice>
    );
  }
  const d = state.data;
  const stale = d?.metadata?.coinList.source === "stale" ? d.metadata.coinList : null;
  const staleNote = stale && (
    <Notice tone="warn" live title="Tokenized-asset list is from an older copy.">
      CoinGecko&apos;s coin list could not be refreshed ({ISSUE_CODE[stale.refreshError ?? ""] ?? "provider error"}), so tokens were matched using the
      copy downloaded <span className="num">{ageText(stale.fetchedAt, now)}</span>. Prices, pools and liquidity below are live; only the list of
      which coins are tokenized assets may be out of date.
    </Notice>
  );
  if (staleNote && d?.status !== "partial") return staleNote;
  if (d?.status === "partial") {
    const tokens = d.failedTokens > 0 ? `${d.succeededTokens} of ${d.scannedTokens} tokens loaded. ` : "";
    return (
      <>
        {staleNote}
        <Notice tone="warn" live title="Partial scan: the results below are real but incomplete." action={retry} className={staleNote ? "mt-3" : undefined}>
          {tokens}Some requests to the market-data provider failed, so tokens may be missing or unnamed:
          <IssueList issues={d.issues} />
        </Notice>
      </>
    );
  }
  return <p className="sr-only" role="status">{d ? `Scan complete: ${d.scannedTokens} tokens scanned.` : "Scanning tokens."}</p>;
}

export type ScanFallback = { failure: ScanFailure | null; onRetry: () => void };

/** The tokenized-asset scan failed, so the Most Traded scan is shown: name both scans, the age of what is shown, and how to retry. */
export function FallbackNotice({ fallback, state }: { fallback: ScanFallback; state: ScanState }) {
  const now = useNow(1000);
  const d = state.data;
  const why = fallback.failure ? apiError(fallback.failure.code) : null;
  return (
    <Notice tone="warn" live title="Showing Most Traded instead"
      action={<Button variant="secondary" size="sm" onClick={fallback.onRetry} title={why ?? undefined}><RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry tokenized assets</Button>}>
      We couldn&apos;t refresh the tokenized-asset list right now. You&apos;re viewing available results from the Most Traded market scan
      {d ? <>, updated <span className="num">{ageText(d.fetchedAt, now)}</span></> : state.phase === "loading" ? ", loading now" : ""}.
      {why && <span className="mt-1 block text-xs text-muted">Tokenized-asset scan: {why}</span>}
    </Notice>
  );
}
