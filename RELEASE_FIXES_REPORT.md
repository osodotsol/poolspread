# PoolSpread: release fixes report

Date: 2026-12-15. Scope: the fixes approved after `FINAL_RELEASE_READINESS_REPORT.md` (F1-F6, client-IP rate limiting, automatic updates) plus what Railway Free needed. Nothing was committed or pushed. Financial calculations and Jupiter quote logic were not touched.

Deployment evidence is in `RAILWAY_DEPLOYMENT_REPORT.md`.

## 1. Fixes

| ID | Change | Where | Evidence |
|---|---|---|---|
| F1 | A scan has a hard **240 s budget** (`SCAN_DEADLINE_MS`). Every stage is raced against what is left. A discovery stage that never answers is a **failed** scan with a `timeout` issue. Pool lookups that hang are `timeout` issues and finished tokens are kept (**partial**). A token whose turn comes after the budget is spent is not even requested. Concurrent identical scans share one run (single flight; nothing is kept after it settles, so `fetchedAt` is never reused). `maxDuration` is 300. | `src/lib/discovery.ts`, `src/lib/api/handlers.ts`, `src/app/api/scan/route.ts` | 4 new tests in `tests/release.test.ts` (hung discovery, hung tokens, skipped tokens, normal scan unchanged) |
| F1 | Client timeouts are above the server budget so the server's own report always arrives first: landing preview 270 s (was 130 s), app scanner 270 s (it had none). A client timeout is shown as `timeout`, not "network". | `LiveScan.tsx`, `Workspace.tsx` | tsc, browser |
| F2 | A failed token price/metadata lookup is no longer shown as "No CoinGecko token price". The token response has an additive `metaError` (an upstream code). The header says "Price lookup failed (reason)" vs "CoinGecko lists no price for this token". | `handlers.ts`, `clientTypes.ts`, `TokenWorkspace.tsx` | tsc; live token response has `metaError: null` |
| F3 | A failed pool load is no longer shown as "no USDC-paired pool". The execution panel receives the load error and says pools could not be loaded and that this does not mean the token has no quotable pool. | `ExecutionPanel.tsx`, `TokenWorkspace.tsx` | tsc |
| F4 | The `--mx/--my` spotlight is removed (it cost ~17.7 ms of style recalculation per pointer move). The halo and the click ring stay (halo ~2.3 ms) and the halo only touches the DOM when its tone changes. Cards lift their outline with plain CSS `:hover`. | `CursorFX.tsx`, `globals.css` | grep: no `--mx`, `is-spot` left |
| F5 | Security headers on every route: Content-Security-Policy (self + the three CoinGecko image hosts; `connect-src 'self'`; `frame-ancestors 'none'`; `object-src 'none'`), nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, HSTS. `X-Powered-By` removed. The wallet package's stylesheet pulled Google Fonts (a third-party request from every visitor's browser): it is now a local copy without that import. | `next.config.ts`, `src/styles/wallet-adapter.css`, `Providers.tsx` | headers test; mock-wallet flow on the production build and on Railway: **0 console/CSP errors**, 0 sign calls; a test asserts the wallet CSS has no external URL |
| F6 | Tablet: the pool and scanner tables now switch to the card list below 1024 px (at 820 px the Quote status and Buy/Sell columns were off-screen). Skip-to-content link (first Tab stop, jumps to `#main`). The token page sets `document.title` ("SPCX · PoolSpread"). README: deep link `/app#<mint>`, deploy section, variables. | `TokenWorkspace.tsx`, `Scanner.tsx`, `layout.tsx`, `Workspace.tsx`, `README.md` | browser at 820 and 390 px: 0 px horizontal overflow; skip link visible and works |
| IP | `TRUSTED_PROXY=railway` trusts **only** `X-Real-IP`. It is opt-in and never auto-detected. Verified on the real Railway edge (section 4). | `env.ts`, `http.ts` | 2 new tests + production check |

## 2. Automatic updates (section 2 of the task)

Enabled, because the CoinGecko quota check says it is safe.

- **Quota (queried server-side, key never printed):** plan "Other", 500 requests/min, 500,000 calls/month, 5,075 used at the time of the check.
- **Cadence:** scanner 90 s, token page 30 s (counted from the end of the previous refresh).
- **Only while visible and in use:** pauses when the tab is hidden (verified: 0 requests in 120 s hidden, then one refresh the moment it is visible again because the data was older than an interval). Stops after 10 minutes without a pointer, key, scroll or touch event and resumes on the next one. A failure doubles the gap up to 5 minutes. Runs never overlap. Offline pauses it.
- **What it refreshes:** the scan (scanner) and `/api/token/<mint>` (pools + token price). It **never** calls `/api/quote`, `/api/compare` or `/api/token/<mint>/risk` (verified in the browser: the only request in 75 s was the token one). Quotes remain explicit user actions.
- **Honest freshness:** the data's own `fetchedAt` / `priceFetchedAt` are shown; nothing is invented. The token page keeps the current data on screen during a refresh and keeps it if a refresh fails. Picked pools are stored by address, so they survive a refresh.
- **Coalescing:** the server caches pools 30 s and trades 15 s, and identical concurrent scans share one run, so any number of open tabs costs about one scan per cache window.
- **Quota governor (new):** the server counts its CoinGecko calls per UTC day. Automatic requests (header `x-ps-poll: 1`) are refused with `poll_paused` (429) above **10,000 calls/day** (about 300k/month, 60% of the plan). A person pressing Refresh or opening a token is never blocked by it. Tested.
- Worst case: one scan is about 16-25 CoinGecko calls, so a tab used continuously around the clock at 90 s would be about 17 calls/min. That is why the idle stop and the daily governor exist.

## 3. Railway Free compatibility changes

- `.npmrc` (`legacy-peer-deps=true`), `engines.node >=22.12.0` (the dependencies require Node 22; Railway builds on Node 22.23.5), `railway.json` (build, start, health check `/api/health`), `src/app/api/health/route.ts`.
- **Cache persistence:** optional `DATA_DIR` (a mounted volume). The Solana coin map (CoinGecko id to mint, **metadata only**) is saved after each successful download and read back on start. The copy keeps its **original download time**, so it is reported as `cached` and expires on the normal 24 h TTL, and it is served as `stale` (with the reason) if a refresh fails. Files are validated with zod and replaced atomically; a corrupt or empty file is ignored; persistence never fails a request. 5 tests. **Verified on Railway:** after a restart the coin list was `cached` with the identical `fetchedAt` as before the restart.
- Linux: 47 source files checked for import-case mismatches (Windows is case-insensitive): 0. The build runs on Linux in Railway's builder.

## 4. Test results (PowerShell/Bash on Windows, Node 24; the Railway build used Node 22)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx eslint` | clean |
| `npx vitest run` | **175 passed, 4 skipped** (the 4 are the live-only tests). 16 files pass. 15 new tests in `tests/release.test.ts`: deadline (4), Railway client IP (2), headers (1), no third-party stylesheet (1), persistence (4), quota governor (2), plus the pre-existing ones |
| `npx next build` | clean; routes include `/api/health` |
| Live tests (`LIVE=1`) | see section 5 |
| Browser, production build, mock Wallet Standard wallet | connect, public-key-only quote (`mint, buyPool, sellPool, sizeUsd, taker`), 0 sign calls, disconnect; 0 CSP errors |
| Browser, 820 px and 390 px | 0 horizontal overflow; pool list shows Buy/Sell and quote status |
| Auto-update (production build) | token page refreshes on schedule; hidden tab sends nothing; visible again refreshes at once; no quote/risk calls |

## 5. Live tests and remaining limitations

`LIVE=1 npx vitest run tests/live.test.ts --testTimeout=240000`: **4 of 4 passed** (27 s; live CoinGecko RWA and top scans, SOL price, live Jupiter two-leg quote, Solana RPC). An earlier run the same evening failed the RWA scan when my connection was crawling (the coin-list download hit its 45 s limit and the scan correctly reported a **failed** scan, not an empty one); once the connection recovered it passed. The production service passed the equivalent checks (section 3 of `RAILWAY_DEPLOYMENT_REPORT.md`).

- The `x-ps-poll` quota governor counts calls per process; a restart resets the counter to zero (conservative enough for a single service).
- The CSP allows inline scripts (`'unsafe-inline'`): Next's bootstrap needs them unless every page renders dynamically with a nonce.
- Local network during this session was extremely slow (about 5 KB/s to GitHub and CoinGecko at times). The local live tests that download the 20.8k-entry coin list could not finish inside their 45 s budget at that speed; the same code on Railway completed a cold scan in about 5 s. That is a property of my connection, not of the code.
- Real wallet extension (Phantom/Solflare) and a real phone were not tested; Firefox and Safari were not tested.
- A `verified_positive` quote result has still never appeared live (every live quote has been `not_profitable` or `unverified`).
