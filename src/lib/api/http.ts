import { isIP } from "node:net";
import { UpstreamError } from "../coingecko";
import { readEnv } from "../env";

/** JSON with bigint -> decimal string (amounts stay exact on the wire). */
export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });
}

/** Errors are mapped to fixed public messages: never echo upstream URLs, headers or keys. */
export function fail(e: unknown): Response {
  if (e instanceof UpstreamError) {
    if (e.status === 503) return json({ error: "service_not_configured" }, 503);
    if (e.status === 404) return json({ error: "token_not_found" }, 404); // CoinGecko 404 = unknown mint
    if (e.status === 429) return json({ error: "upstream_rate_limited" }, 503, { "retry-after": "10" });
    return json({ error: "upstream_error" }, 502);
  }
  if (e instanceof RequestError) return json({ error: e.code }, e.status);
  return json({ error: "internal_error" }, 500);
}

export class RequestError extends Error {
  constructor(public code: string, public status = 400) { super(code); }
}

const buckets = new Map<string, { n: number; reset: number }>();
/** Fixed-window per-client limiter for expensive endpoints (Jupiter quota protection). */
export function rateLimit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  if (buckets.size > 2000) for (const [k, v] of buckets) if (now >= v.reset) buckets.delete(k); // bound memory
  const b = buckets.get(key);
  if (!b || now >= b.reset) { buckets.set(key, { n: 1, reset: now + windowMs }); return true; }
  b.n += 1;
  return b.n <= max;
}
export const _resetRateLimits = () => buckets.clear();
export const rateLimitTableSize = () => buckets.size;

/** Same-origin guard for POST: stops other websites from spending this server's API quota via a visitor's browser. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host) throw new RequestError("origin_required", 403);
  let o: string;
  try { o = new URL(origin).host; } catch { throw new RequestError("origin_invalid", 403); }
  if (o !== host) throw new RequestError("cross_origin_forbidden", 403);
}

/**
 * Client identity for rate limiting. Forwarding headers are client-controlled unless a trusted edge overwrites them,
 * so they are only believed when the deployment says so (Vercel: x-vercel-forwarded-for / x-real-ip / x-forwarded-for
 * are set by the edge and any client-supplied value is discarded). Anywhere else every request shares one bucket
 * ("direct"), which can never be bypassed by header spoofing; the global cap then is the effective limit.
 */
export function clientKey(req: Request, trusted: "vercel" | "railway" | "none" = readEnv().trustedProxy): string {
  if (trusted === "none") return "direct";
  // Railway: only X-Real-IP, which the edge overwrites on every public request. X-Forwarded-For has no stable hop order there, so it is never read.
  for (const h of trusted === "railway" ? ["x-real-ip"] : ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"]) {
    const v = req.headers.get(h)?.split(",")[0].trim();
    if (v && isIP(v)) return v;
  }
  return "unknown"; // trusted proxy but no valid IP: shared bucket, not per-client
}
