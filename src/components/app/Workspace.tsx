"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { ChevronRight, LayoutList } from "lucide-react";
import type { ScanFailureBody, ScanResponse, TokenGroup } from "@/lib/clientTypes";
import { cx, Logo } from "../ui";
import Scanner from "./Scanner";
import TokenWorkspace from "./TokenWorkspace";
import { useVisiblePoll } from "./usePolling";

export type Mode = "rwa" | "top";
export interface ScanState {
  phase: "loading" | "ready" | "failed";
  refreshing: boolean;
  data: ScanResponse | null;
  failure: { code: string; body: ScanFailureBody; retryAfterS: number | null; at: number } | null;
}
const EMPTY: ScanState = { phase: "loading", refreshing: false, data: null, failure: null };
/** Longer than the server's 240 s scan deadline (SCAN_DEADLINE_MS) so the server's own timeout/partial report arrives first. */
const SCAN_CLIENT_TIMEOUT_MS = 270_000;
/** Scanner auto-refresh gap. Server pool lookups are cached 30 s, so any number of open tabs costs one scan per window. */
const SCAN_POLL_MS = 90_000;
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/* The URL hash is the single source of truth for the selected token: Back/Forward, reloads and shared links all work. */
const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb); window.addEventListener("popstate", cb);
  return () => { window.removeEventListener("hashchange", cb); window.removeEventListener("popstate", cb); };
};
const readHash = () => window.location.hash.slice(1);
export function navigate(mint: string | null) {
  if (mint) window.location.hash = mint;
  else if (window.location.hash) { window.history.pushState(null, "", window.location.pathname); window.dispatchEvent(new HashChangeEvent("hashchange")); }
  window.scrollTo({ top: 0 });
}

export default function Workspace() {
  const hash = useSyncExternalStore(subscribe, readHash, () => "");
  const mint = MINT_RE.test(hash) ? hash : null;
  const [mode, setMode] = useState<Mode>("rwa");
  const [scans, setScans] = useState<Record<Mode, ScanState>>({ rwa: EMPTY, top: EMPTY });
  const ctrl = useRef<Partial<Record<Mode, AbortController>>>({});
  // When the default tokenized-asset scan fails outright, show the Most Traded scan instead (once, automatically) and
  // say so. Choosing a universe by hand disarms it, so an explicit choice is never overridden.
  const [fallback, setFallback] = useState({ armed: true, active: false });
  // the token opened most recently: highlighted in the scanner when you come back to it
  const [lastViewed, setLastViewed] = useState<string | null>(null);
  if (mint && mint !== lastViewed) setLastViewed(mint);

  /** Starts a scan request; state updates happen only in its callbacks. Returns the controller. */
  const fetchScan = useCallback((m: Mode, auto = false) => {
    ctrl.current[m]?.abort();
    const ac = new AbortController(); ctrl.current[m] = ac;
    // client budget > the server's 240 s scan deadline, so the server's own partial/timeout report always arrives first
    const signal = AbortSignal.any([ac.signal, AbortSignal.timeout(SCAN_CLIENT_TIMEOUT_MS)]);
    const done: Promise<boolean> = fetch(`/api/scan?mode=${m}&limit=16`, { signal, cache: "no-store", ...(auto ? { headers: { "x-ps-poll": "1" } } : {}) })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as ScanFailureBody;
        if (r.ok) { setScans((s) => ({ ...s, [m]: { phase: "ready", refreshing: false, data: body as ScanResponse, failure: null } })); return true; }
        const ra = Number(r.headers.get("retry-after"));
        // keep the last good result visible; surface the failure next to it
        setScans((s) => ({ ...s, [m]: { phase: s[m].data ? "ready" : "failed", refreshing: false, data: s[m].data,
          failure: { code: body.error ?? `http_${r.status}`, body, retryAfterS: Number.isFinite(ra) && ra > 0 ? ra : null, at: Date.now() } } }));
        return false;
      })
      .catch((e) => {
        if (ac.signal.aborted) return false; // superseded or unmounted: not a failure
        const code = e?.name === "TimeoutError" ? "timeout" : "network";
        setScans((s) => ({ ...s, [m]: { phase: s[m].data ? "ready" : "failed", refreshing: false, data: s[m].data, failure: { code, body: {}, retryAfterS: null, at: Date.now() } } }));
        return false;
      });
    return Object.assign(ac, { done });
  }, []);
  const refresh = useCallback((m: Mode) => {
    setScans((s) => ({ ...s, [m]: { ...s[m], phase: s[m].data ? "ready" : "loading", refreshing: !!s[m].data, failure: s[m].data ? s[m].failure : null } }));
    fetchScan(m);
  }, [fetchScan]);

  // Load a mode's scan when it has no data yet. The cleanup aborts only that request, so StrictMode's double effect
  // and Activity hide/show cycles simply start it again instead of leaving the scanner waiting forever.
  const have = !!scans[mode].data;
  useEffect(() => {
    if (have) return;
    const ac = fetchScan(mode);
    return () => ac.abort();
  }, [mode, have, fetchScan]);

  // Automatic refresh of the SCANNER only (never quotes): every 90 s while the tab is visible and this list is on screen.
  const scanning = scans[mode].phase === "ready" && !scans[mode].refreshing;
  useVisiblePoll(() => fetchScan(mode, true).done, { intervalMs: SCAN_POLL_MS, enabled: !mint && scanning, resetKey: mode });

  if (mode === "rwa" && fallback.armed && scans.rwa.phase === "failed") { setMode("top"); setFallback({ armed: false, active: true }); }
  const chooseMode = (m: Mode) => { setFallback({ armed: false, active: false }); setMode(m); };
  const retryRwa = () => { ctrl.current.rwa?.abort(); setScans((s) => ({ ...s, rwa: EMPTY })); setFallback({ armed: true, active: false }); setMode("rwa"); };

  // the document title follows the view: "SYMBOL · PoolSpread" on a token page, "Scanner · PoolSpread" otherwise
  const titleSymbol = mint ? (scans.rwa.data?.symbols[mint] ?? scans.top.data?.symbols[mint] ?? null) : null;
  useEffect(() => {
    document.title = mint ? `${titleSymbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`} · PoolSpread` : "Scanner · PoolSpread";
  }, [mint, titleSymbol]);

  const group: TokenGroup | null = mint ? (scans.rwa.data?.groups.find((g) => g.mint === mint) ?? scans.top.data?.groups.find((g) => g.mint === mint) ?? null) : null;
  const scanSymbol = mint ? (scans.rwa.data?.symbols[mint] ?? scans.top.data?.symbols[mint] ?? group?.rwa?.symbol ?? null) : null;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
          <Logo />
          <span className="hidden h-5 w-px bg-line sm:block" aria-hidden />
          <nav aria-label="Workspace" className="flex min-w-0 items-center gap-1 text-[13px]">
            <button type="button" onClick={() => navigate(null)} aria-current={!mint ? "page" : undefined}
              className={cx("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors duration-150", !mint ? "bg-ink/[.06] text-ink" : "text-muted hover:bg-ink/[.04] hover:text-ink")}>
              <LayoutList className="h-4 w-4" aria-hidden /> Scanner
            </button>
            {mint && (
              <>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                <span aria-current="page" className="ps-fade truncate rounded-md bg-ink/[.06] px-2.5 py-1.5 font-medium">{scanSymbol ?? (mint ? `${mint.slice(0, 4)}…${mint.slice(-4)}` : "Token")}</span>
              </>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/#how" transitionTypes={["ps-page"]} className="ps-navlink hidden rounded-md px-2.5 py-1.5 text-[13px] text-muted transition-colors hover:text-ink md:inline-block">How it works</Link>
            <div className="hidden sm:block"><WalletMultiButton /></div>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-12 pt-5 sm:px-6">
        {mint
          ? <TokenWorkspace key={mint} mint={mint} group={group} scanSymbol={scanSymbol} />
          : <Scanner mode={mode} setMode={chooseMode} state={scans[mode]} onRefresh={() => refresh(mode)} lastViewed={lastViewed}
              fallback={fallback.active && mode === "top" ? { failure: scans.rwa.failure, onRetry: retryRwa } : null} />}
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-4 text-xs text-muted sm:px-6">
          <span>Quotes only. PoolSpread never signs, sends or executes transactions. Not investment advice.</span>
          <span className="sm:ml-auto">Market data <a className="underline hover:text-ink" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a> · On-chain pool data <a className="underline hover:text-ink" href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">GeckoTerminal</a> · Quotes <a className="underline hover:text-ink" href="https://jup.ag" target="_blank" rel="noreferrer">Jupiter</a></span>
        </div>
      </footer>
    </div>
  );
}
