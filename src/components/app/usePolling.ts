"use client";
import { useEffect, useRef } from "react";

export interface PollOptions {
  /** normal gap between refreshes */
  intervalMs: number;
  /** polling runs only while true; changing `resetKey` restarts the schedule (e.g. different token or scan mode) */
  enabled: boolean;
  resetKey?: string;
  /** stop after this long without any pointer, key, scroll or touch activity (resumes on the next one) */
  idleMs?: number;
  /** after a failed refresh the gap doubles, up to this */
  maxBackoffMs?: number;
}

/**
 * Refreshes market data on a timer, only while the tab is visible and the person is around.
 * `tick` resolves true on success; a failure doubles the gap (up to maxBackoffMs) and a success resets it.
 * Never overlaps runs. It does no fetching itself, and must never be pointed at quote or risk endpoints.
 */
export function useVisiblePoll(tick: () => Promise<boolean>, { intervalMs, enabled, resetKey = "", idleMs = 10 * 60_000, maxBackoffMs = 5 * 60_000 }: PollOptions) {
  const tickRef = useRef(tick);
  useEffect(() => { tickRef.current = tick; });

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = intervalMs;
    let lastRun = Date.now();
    let lastActivity = Date.now();
    let running = false;
    let idle = false;
    let disposed = false;

    const schedule = () => {
      clearTimeout(timer);
      if (disposed || running || idle || document.hidden) return;
      timer = setTimeout(run, Math.max(0, lastRun + delay - Date.now()));
    };
    async function run() {
      if (disposed || running || document.hidden) return;
      if (Date.now() - lastActivity > idleMs) { idle = true; return; } // paused until the person comes back
      if (typeof navigator !== "undefined" && navigator.onLine === false) { schedule(); return; }
      running = true; lastRun = Date.now();
      let ok = false;
      try { ok = await tickRef.current(); } catch { ok = false; }
      running = false;
      if (disposed) return;
      delay = ok ? intervalMs : Math.min(delay * 2, maxBackoffMs);
      lastRun = Date.now();
      schedule();
    }
    const onActivity = () => {
      lastActivity = Date.now();
      if (idle) { idle = false; if (Date.now() - lastRun >= delay) void run(); else schedule(); }
    };
    const onVisibility = () => {
      if (document.hidden) { clearTimeout(timer); return; }
      // back in view: refresh right away only if the data is already older than one interval
      if (Date.now() - lastRun >= delay) void run(); else schedule();
    };
    const evs = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
    evs.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    schedule();
    return () => {
      disposed = true; clearTimeout(timer);
      evs.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, intervalMs, idleMs, maxBackoffMs, resetKey]);
}
