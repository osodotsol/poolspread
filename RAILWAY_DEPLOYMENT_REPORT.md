# PoolSpread: Railway deployment report

Date: 2026-12-15. Deployed with the Railway CLI v5.89.1 from a staging copy of the working tree. Nothing was committed or pushed.

## Public URL

**https://poolspread-production.up.railway.app** (Railway's free subdomain, HTTPS, served from the London edge `lhr1`).

- Landing: `/` · Scanner: `/app` · Token deep link: `/app#<mint>` · Health: `/api/health`
- Project `poolspread` (`9e407555-b3d2-4500-9d9f-63fe3925792f`), service `poolspread` (`1455f0ae-82ca-4a46-b98c-51b669b93d15`), environment `production`.

## 1. Status

| | |
|---|---|
| Deployment | **Live and healthy.** Built on Railway (Railpack, Node 22.23.5, Linux x64), `next start`, port from `PORT` (8080) |
| Plan | **No card, no paid plan, no usage subscription.** See section 4 |
| Volume | 500 MB at `/data` (the coin map, metadata only) |
| Variables | `COINGECKO_PRO_API_KEY` (set from the git-ignored `.env.local` through stdin; never printed, never in the build, not in any report), `TRUSTED_PROXY=railway`, `NODE_OPTIONS=--max-old-space-size=384`, `DATA_DIR=/data` |
| Not set | `JUPITER_API_KEY`, `JUPITER_RPS` (keyless Jupiter, 0.5 RPS), `SOLANA_RPC_URL` (public RPC; holder data may be rate limited) |

How it was deployed: a copy of the project (`src`, `tests`, `vendor`, config; 1.2 MB, no `node_modules`, no `.env*`, no `artifacts`, no reports) was uploaded with `railway up`. The first upload contained a temporary `/api/zz-debug` route to observe the edge's client-IP headers; it was removed and redeployed (it now returns 404). That route never existed in the working tree.

## 2. What the Railway edge does with client IP headers (verified, not assumed)

Probe from this PC, with and without forged headers (the debug route was removed afterwards):

| Request headers sent | `X-Real-IP` seen by the app | `X-Forwarded-For` seen by the app |
|---|---|---|
| none | my real public IP | `<my IP>, <Railway edge IP>` |
| `X-Real-IP: 1.2.3.4`, `X-Forwarded-For: 5.6.7.8`, `X-Vercel-Forwarded-For: 9.9.9.9` | **my real IP (forged value discarded)** | `<my IP>, <edge IP>` (forged value discarded) |
| `X-Forwarded-For: 8.8.8.8, 7.7.7.7`, `Forwarded: for=6.6.6.6` | my real IP | `<my IP>, <edge IP>`; the `Forwarded` header **is passed through unchanged**, so the app never reads it |

Decision: `TRUSTED_PROXY=railway` reads **only `X-Real-IP`**. Not tested: an IPv6 client (this PC has no IPv6 route) and Railway's private network (requests over `*.railway.internal` skip the edge; this service is not used that way).

Rate limit on production: 200 parallel GETs gave 143 x 429; a request with a forged `X-Real-IP` immediately afterwards was still 429 (the forgery did not reset the bucket); after the 60 s window it was 400 (served) again. Cross-origin POST to `/api/quote`: 403.

## 3. Production verification

| Check | Result |
|---|---|
| HTTPS, startup | `GET /api/health` 200; `Strict-Transport-Security` present; `Server: railway-hikari`; no `X-Powered-By` |
| Security headers | CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy, HSTS all present on `/` and the API |
| **Cold scanner** (tokenized assets, fresh process, first request, full coin list download) | **5.7 s**, HTTP 200, `status: complete`, 16/16 tokens, 15 groups, no issues, `coinList.source: "fresh"` |
| Warm scan | 1.7 s, `coinList.source: "cached"` (same download time) |
| Most Traded scan | 2.4 s, complete, 16/16 |
| **Cache persistence** | after `railway redeploy` the first scan reported `coinList.source: "cached"` with the **identical** original `fetchedAt`: the coin map came back from the volume. Second restart: cold-cache scan 5.0 s. (One post-restart scan took 49 s; a repeat took 5 s, so that was a CoinGecko transient, not the cache.) |
| Token data | `/api/token/<SPCX mint>`: 200, token price present, `metaError: null`, 12 pools, `fetchedAt` current |
| **Quote** (public taker address only) | Raydium buy / Orca sell, $250: `not_profitable`, net -829,110 raw (-33.1 bps), leg 2 input equals leg 1 output exactly. Another pair with a stale sell pool correctly came back `unverified`. This is a live Jupiter result through Railway |
| Browser (headless Edge) against the live URL | landing live preview shows real tokens and logos (SPCX, MU, NVDAx, SPYx, TSLAx); scanner 15 rows, 15/15 logos loaded; token page title "SPCX · PoolSpread", price line "CoinGecko token price · 2s ago · pools loaded 0s ago"; risk panel renders; **0 console errors** (so no CSP violations) |
| Wallet (mock Wallet Standard provider, no real wallet available) | connect, quote with the connected public key, **0 sign calls**, disconnect; 0 errors. A real Phantom/Solflare has not been tested |
| Phone (390 px) | landing and scanner: 0 px horizontal overflow, 0 errors |
| Screenshots | `artifacts/railway-production/` (landing desktop/phone, scanner desktop/phone, token, risk) |

Not exercised on the live service: the 240 s scan deadline (unit-tested; a live run finished in seconds), and the daily poll budget (unit-tested).

## 4. Cost: confirmed $0, with the actual numbers

Queried from Railway's API (no card details read):

- Workspace plan is reported as `HOBBY` because new accounts start in the **30-day trial** (`isTrialing: true`, `trialDaysRemaining: 30`). There is **no payment method on file** (`defaultPaymentMethodId: null`) and `isUsageSubscriber: false`, so nothing can be charged. Credit: $5.00, **used so far about $0.0001 ($4.9999 left)**.
- Trial limits seen: 1 GB RAM and 2 vCPU ceilings. Railway's Free plan after the trial is 0.5 GB RAM / 1 vCPU; the app was sized for that (see below).
- What happens at the end (Railway's published behaviour, not something I could test): when the trial ends or the credit runs out, running deployments stop until the workspace is downgraded to the Free plan ($0, $5 credit every month, no card). Nothing is billed without a card; if you ever add a card or move to Hobby, billing starts, so do not.
- Last hour of metrics from the CLI: CPU avg < 0.01 vCPU (max 0.04); memory 103 MB now, avg 26 MB, **peak 293 MB** (during scans and a deploy, trial limit 1024 MB); egress 0.77 MB; volume 33 MB of 500 MB; 432 requests (97 x 2xx, the 335 x 4xx are my deliberate rate-limit and validation tests), 0 x 5xx; p50 8 ms, p95 1.4 s, p99 7.6 s (scans and quotes are the slow ones; the 49 s scan mentioned above is a single outlier).
- My own estimate (from Railway's published per-unit prices as I remember them, not verified here): always-on with this load is roughly $1-1.5 a month of the $5 credit. The credit counter above is the authority; check it on the dashboard.
- Peak memory 293 MB is below the 512 MB Free limit with 219 MB headroom; `NODE_OPTIONS=--max-old-space-size=384` caps the heap. A local production build peaked at 116 MB working set after several scans (the coin list JSON parse is the transient spike).

## 5. Confirmed limitations

1. **Trial to Free:** the service keeps running only while the trial/credit lasts. After the 30 days you must downgrade to Free in the Railway dashboard (no card) and the service continues within the Free limits. If the credit ever runs out, services stop until the next cycle.
2. **Sleeping:** Free services may sleep after a few minutes without outbound traffic and wake on the next request (Railway's description; I did not observe a sleep). A wake loses the in-memory caches but the coin map is restored from the volume, so the first scan is about 5 s, not 30-50 s.
3. Request timeout of Railway's proxy: not confirmed in docs. Scans finished in seconds; the app's own limit is a 240 s scan deadline and 270 s client timeouts.
4. `railway.json` works but Railway marks "config as code" deprecated (valid until 2027-01-01). The migration is a small follow-up, not a blocker.
5. Jupiter is keyless (0.5 RPS shared by all visitors) and Solana RPC is the public endpoint. Provide `JUPITER_API_KEY`/`JUPITER_RPS` and `SOLANA_RPC_URL` if you expect real traffic.
6. Only one service instance exists, so rate-limit counters and the CoinGecko daily call counter are per process and reset on restart.
7. The running service is a snapshot of the staging copy. Changes to the working tree need another `railway up` (steps below).

## 6. How to redeploy / operate

```powershell
# CLI binary used here (v5.89.1, official GitHub release):
# (a local copy of the official GitHub release was used; GitHub downloads were very slow here)
# install normally: npm i -g @railway/cli   (or scoop/winget)
railway login
railway link          # pick project "poolspread"
railway up --service poolspread   # from a folder containing src, tests, vendor and the config files (no node_modules, no .env*)
railway logs --service poolspread
railway domain        # shows poolspread-production.up.railway.app
```

## 7. Submission checklist

- [ ] Open https://poolspread-production.up.railway.app in a normal browser and a phone: landing live preview, `/app` scanner, one token page, one quote (use a public address).
- [ ] If a real wallet is handy (Phantom/Solflare): connect and quote once.
- [ ] In the Railway dashboard confirm the Usage page shows well under $5 and no payment method; set a reminder for day 25 to downgrade the workspace to **Free** (no card).
- [ ] Decide on a licence (no LICENSE file yet) and add it to the repo.
- [ ] Commit the work when you decide (everything is still uncommitted: 29+ paths). Suggested: one commit, then push to a public repo for the submission. Do not commit `.env.local` (git-ignored).
- [ ] Submission pack: the live URL, the repo link, README (updated with deploy section), a 60-90 s screen recording (landing -> scanner -> token -> quote -> outcome), and the reports: `FINAL_RELEASE_READINESS_REPORT.md`, `RELEASE_FIXES_REPORT.md`, `RAILWAY_DEPLOYMENT_REPORT.md`, `BACKEND_ACCEPTANCE_REPORT.md`, `FRONTEND_FINAL_REFINEMENT_REPORT.md`.
- [ ] Say plainly in the submission text: quotes only, nothing is signed or executed, no profit promise; no `verified_positive` quote has been observed live, and every live quote so far was `not_profitable` or `unverified`.
