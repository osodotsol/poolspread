"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ScanFailureBody, ScanIssue, ScanResponse, TokenGroup } from "@/lib/clientTypes";
import { apiError, ISSUE_CODE, ISSUE_STAGE } from "@/lib/copy";
import { comparablePools } from "../scanMath";

/**
 * One live scan for the whole landing page (hero preview + product tour), so the page makes a single request.
 *
 * Why the fallback exists: the tokenized-asset universe needs CoinGecko's full coin list first (~20k coins). The server
 * allows that download 45 s and keeps the last good copy for 24 h, but a cold server on a slow connection can still fail
 * it (HTTP 502/503, issue rwa_list). The "most traded" universe does not depend on that list, so the preview tries it
 * next and says so. Both are real scans; nothing is ever filled in.
 */
export type Universe = "rwa" | "top";
export interface Attempt { universe: Universe; code: string; issues: ScanIssue[]; httpStatus: number | null }
export interface LiveScanState {
  phase: "loading" | "ready" | "unavailable";
  universe: Universe;
  data: ScanResponse | null;
  /** failed attempts, in order (a fallback keeps the reason the first universe failed) */
  attempts: Attempt[];
  startedAt: number;
  rows: TokenGroup[];
  selected: string | null;
  select: (mint: string) => void;
  retry: () => void;
}
const Ctx = createContext<LiveScanState | null>(null);
export const useLiveScan = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useLiveScan outside LiveScanProvider");
  return c;
};

const CLIENT_TIMEOUT_MS = 270_000; // longer than the server's 240 s scan deadline, so its own timeout/partial report arrives first

async function scanOnce(universe: Universe, signal: AbortSignal): Promise<{ ok: true; data: ScanResponse } | { ok: false; attempt: Attempt }> {
  const timeout = AbortSignal.timeout(CLIENT_TIMEOUT_MS);
  try {
    const r = await fetch(`/api/scan?mode=${universe}&limit=16`, { signal: AbortSignal.any([signal, timeout]), cache: "no-store" });
    const body = (await r.json().catch(() => ({}))) as ScanFailureBody;
    if (r.ok && Array.isArray(body.groups)) return { ok: true, data: body as ScanResponse };
    return { ok: false, attempt: { universe, code: body.error ?? `http_${r.status}`, issues: body.issues ?? [], httpStatus: r.status } };
  } catch (e) {
    if (signal.aborted) throw e;
    return { ok: false, attempt: { universe, code: timeout.aborted ? "client_timeout" : "network", issues: [], httpStatus: null } };
  }
}

/** Plain-language reason for one failed attempt, built only from the server's codes. */
export function describeAttempt(a: Attempt) {
  if (a.code === "client_timeout") return "The scan did not finish within 90 seconds.";
  const stages = [...new Map(a.issues.map((i) => [`${i.stage}|${i.code}`, i])).values()]
    .map((i) => `${ISSUE_CODE[i.code] ?? i.code} (${ISSUE_STAGE[i.stage] ?? i.stage})`);
  return stages.length ? stages.join("; ") : apiError(a.code);
}

export function LiveScanProvider({ children }: { children: React.ReactNode }) {
  const [s, setS] = useState<Pick<LiveScanState, "phase" | "universe" | "data" | "attempts" | "startedAt">>({ phase: "loading", universe: "rwa", data: null, attempts: [], startedAt: 0 });
  const [picked, setPicked] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    const t0 = Date.now();
    (async () => {
      setS((p) => ({ ...p, startedAt: t0 }));
      const attempts: Attempt[] = [];
      for (const u of ["rwa", "top"] as const) {
        const r = await scanOnce(u, ac.signal);
        if (ac.signal.aborted) return;
        if (r.ok) { setS({ phase: "ready", universe: u, data: r.data, attempts, startedAt: t0 }); return; }
        attempts.push(r.attempt);
        setS((p) => ({ ...p, universe: "top", attempts: [...attempts], startedAt: t0 }));
      }
      setS({ phase: "unavailable", universe: "rwa", data: null, attempts, startedAt: t0 });
    })().catch(() => { /* aborted on unmount */ });
    return () => ac.abort();
  }, [nonce]);

  const retry = useCallback(() => { setS({ phase: "loading", universe: "rwa", data: null, attempts: [], startedAt: Date.now() }); setNonce((n) => n + 1); }, []);
  // rows worth previewing: at least two comparable pools, best covered first (backend order)
  const rows = useMemo(() => (s.data?.groups ?? []).filter((g) => g.comparablePools >= 2 && comparablePools(g).length >= 2).slice(0, 5), [s.data]);
  const selected = picked && rows.some((r) => r.mint === picked) ? picked : rows[0]?.mint ?? null;

  const value = useMemo<LiveScanState>(() => ({ ...s, rows, selected, select: setPicked, retry }), [s, rows, selected, retry]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
