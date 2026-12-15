/** Tiny TTL cache with in-flight de-duplication (server memory, per instance). */
interface Entry<T> { at: number; ttl: number; value?: T; promise?: Promise<T> }
const MAX_ENTRIES = 1000;
const store = new Map<string, Entry<unknown>>();

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit) {
    if (hit.promise) return hit.promise;
    if (hit.value !== undefined && now - hit.at < ttlMs) return hit.value;
  }
  if (store.size >= MAX_ENTRIES) prune(now);
  const promise = load().then(
    (value) => { store.set(key, { at: Date.now(), ttl: ttlMs, value }); return value; },
    (err) => { store.delete(key); throw err; },
  );
  store.set(key, { at: now, ttl: ttlMs, promise });
  return promise;
}

/** Drop expired entries; if still full, drop the oldest settled ones (Map keeps insertion order). */
function prune(now: number) {
  for (const [k, e] of store) if (!e.promise && now - e.at >= e.ttl) store.delete(k);
  for (const [k, e] of store) { if (store.size < MAX_ENTRIES) break; if (!e.promise) store.delete(k); }
}
/** Forget one entry (used so an incomplete result is never kept for a full TTL). */
export function invalidate(key: string) { store.delete(key); }
export const cacheSize = () => store.size;
const clearHooks: (() => void)[] = [];
/** Other server-memory stores (metadata last-good copies, identity LRU) register here so clearCache resets them too. */
export function onClear(fn: () => void) { clearHooks.push(fn); }
export function clearCache() { store.clear(); clearHooks.forEach((f) => f()); }
