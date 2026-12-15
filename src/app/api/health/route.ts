/** Liveness probe for the host health check: no provider calls, no secrets, no per-request work. */
export function GET() {
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
