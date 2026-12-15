/** Serialises async jobs and enforces a minimum gap between job starts. */
export class RateLimitedQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private lastStart = 0;
  private inFlight = 0;
  get pending() { return this.inFlight; }
  constructor(private minGapMs: number, private now: () => number = Date.now,
              private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {}

  setMinGap(ms: number) { this.minGapMs = ms; }

  run<T>(job: () => Promise<T>): Promise<T> {
    this.inFlight++;
    const result = this.tail.then(async () => {
      const wait = this.lastStart + this.minGapMs - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastStart = this.now();
      return job();
    });
    this.tail = result.then(() => undefined, () => undefined).finally(() => { this.inFlight--; });
    return result;
  }
}

/** Map with bounded concurrency (for CoinGecko fan-out). */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}
