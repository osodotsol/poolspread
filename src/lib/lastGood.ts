/**
 * Last-good store for slow-changing METADATA (never prices, trades, liquidity or quotes).
 *
 *  - fresh  : loaded by this call (or by the refresh this call joined)
 *  - cached : a successful copy younger than the TTL
 *  - stale  : the TTL has passed and the refresh failed, so the previous successful copy is served,
 *             together with the reason (refreshError) and its real age (fetchedAt)
 *
 * One refresh at a time (single flight): concurrent callers share the same download.
 * A failed refresh never replaces the last good value and never counts as an empty success.
 * After a failed refresh, the stale copy is served without re-downloading for `retryAfterFailureMs`,
 * so an outage does not turn every request into another slow download.
 * Holds exactly one value per store: memory is bounded by construction.
 */
import { onClear } from "./cache";

export type MetaSource = "fresh" | "cached" | "stale";
export interface MetaRead<T> {
  value: T;
  source: MetaSource;
  /** when the served copy was downloaded (ms epoch) */
  fetchedAt: number;
  /** only for source "stale": why the latest refresh failed */
  refreshError?: string;
}

export interface LastGoodOptions<T> {
  ttlMs: number;
  retryAfterFailureMs: number;
  load: () => Promise<T>;
  /** maps a load error to a short, non-sensitive reason code */
  classify: (e: unknown) => string;
  now?: () => number;
  /**
   * Optional best-effort disk copy (a Railway volume), so a restart or a sleeping service wakes up with the last good list
   * instead of a cold 30-50 s download. `read` returns the copy with its ORIGINAL download time (so its age is reported
   * honestly and it expires on the normal TTL); errors in either direction are ignored: persistence never fails a request.
   */
  persist?: { read: () => { value: T; at: number } | null; write: (value: T, at: number) => void };
}

export interface LastGood<T> {
  get(): Promise<MetaRead<T>>;
  /** what is held right now, without loading (for diagnostics and tests) */
  peek(): { fetchedAt: number; lastFailureAt: number | null; lastError: string | null } | null;
  reset(): void;
}

export function lastGood<T>(o: LastGoodOptions<T>): LastGood<T> {
  const now = () => (o.now ? o.now() : Date.now());
  let good: { value: T; at: number } | null = null;
  let lastFailureAt: number | null = null;
  let lastError: string | null = null;
  let inflight: Promise<MetaRead<T>> | null = null;
  let seeded = false;
  const seed = () => {
    if (seeded) return; seeded = true;
    if (good || !o.persist) return;
    try { const p = o.persist.read(); if (p && p.at <= now()) good = p; } catch { /* unreadable copy: ignore */ }
  };

  const refresh = (): Promise<MetaRead<T>> => {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const value = await o.load();
        good = { value, at: now() };
        lastFailureAt = null; lastError = null;
        try { o.persist?.write(value, good.at); } catch { /* best effort */ }
        return { value, source: "fresh" as const, fetchedAt: good.at };
      } catch (e) {
        lastFailureAt = now(); lastError = o.classify(e);
        if (good) return { value: good.value, source: "stale" as const, fetchedAt: good.at, refreshError: lastError };
        throw e; // nothing to fall back to: the caller reports the failure
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  };

  const store: LastGood<T> = {
    async get() {
      seed();
      const t = now();
      if (good && t - good.at < o.ttlMs) return { value: good.value, source: "cached", fetchedAt: good.at };
      // expired (or never loaded). Recently failed with a copy in hand: serve it as stale, do not hammer the provider.
      if (good && lastFailureAt != null && t - lastFailureAt < o.retryAfterFailureMs)
        return { value: good.value, source: "stale", fetchedAt: good.at, refreshError: lastError ?? "upstream_error" };
      return refresh();
    },
    peek: () => (good || lastFailureAt != null ? { fetchedAt: good?.at ?? 0, lastFailureAt, lastError } : null),
    reset() { good = null; lastFailureAt = null; lastError = null; inflight = null; seeded = false; },
  };
  onClear(() => store.reset());
  return store;
}

/** Small LRU with a per-entry TTL, for per-token identity metadata. Bounded by maxEntries. */
export class BoundedTtlMap<V> {
  private m = new Map<string, { v: V; at: number }>();
  constructor(private maxEntries: number, private ttlMs: number, private clock?: () => number) {
    onClear(() => this.m.clear());
  }
  private now() { return this.clock ? this.clock() : Date.now(); }
  get(k: string): V | undefined {
    const e = this.m.get(k);
    if (!e) return undefined;
    if (this.now() - e.at >= this.ttlMs) { this.m.delete(k); return undefined; }
    this.m.delete(k); this.m.set(k, e); // mark as recently used
    return e.v;
  }
  set(k: string, v: V) {
    this.m.delete(k);
    this.m.set(k, { v, at: this.now() });
    while (this.m.size > this.maxEntries) this.m.delete(this.m.keys().next().value as string);
  }
  get size() { return this.m.size; }
}
