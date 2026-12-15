# PoolSpread: final release readiness report

Audit date: 2026-12-15. Repo `C:\projects\poolspread`. Method: read the acceptance and refinement reports, then verified each workstream against the **production build** (`next build` + `next start` on a fresh process, port 3100) and the dev server (port 3000), using headless Edge.

## Decision: **CONDITIONAL GO**

The product is functionally sound and honest about its data. No defect touches the money path. Every automated gate passes. Release is **blocked on one decision and four small fixes**, none of which is a redesign:

| # | Condition | Type | Section |
|---|---|---|---|
| C1 | Choose the production host (nothing is configured) and set its duration/proxy limits | Decision | 2 |
| C2 | Configure a private `SOLANA_RPC_URL` and `TRUSTED_PROXY` | Configuration | 2, 6 |
| C3 | Fix two statements that blame the wrong cause (pool-load failure shown as "no USDC-paired pool"; metadata failure shown as "No CoinGecko token price") | Code, small | 5 |
| C4 | Add a scan-level deadline so a slow provider yields a partial result instead of a host-killed request | Code, backend, small | 2 |
| C5 | Re-verify on the real host (cold scan, limits, headers, a **real** wallet extension) | Verification | 9 |

Everything not listed there is "should fix" or "accepted". **Nothing was changed in this audit**: all fixes below need your approval (§8).

---

## 1. Verification summary

| Gate | Result | Evidence |
|---|---|---|
| Offline Vitest | **PASS** 160 passed, 4 skipped (live-only) | 15 files pass |
| TypeScript, ESLint | **PASS** both clean | |
| Production build | **PASS** all 8 routes; `maxDuration` present in the build manifest | |
| Live tests (`LIVE=1`, 180 s timeout) | **PASS with flakes**: see below | |
| Secret scan | **PASS** | below |
| Accessibility structure + contrast | **PASS** | §4 |
| Reduced motion | **PASS** | §4 |
| Wallet connect, public-address quote | **PASS (simulated provider)** | §6 |
| Provider failure and recovery | **PASS** | §6 |
| Hosting compatibility | **OPEN**: no host chosen | §2 |
| Automatic updates | **NOT IMPLEMENTED** | §3 |

**Live-test history, same code, same day:**

| Run | Result | Cause of failure |
|---|---|---|
| 1 | 4/4 pass | n/a |
| 2 | 2 failed | CoinGecko timed out: durations were exactly 45 s (coin list) and 15 s (top pools), and the scans returned `failed`, not data |
| 3 | 3/4 | Solana RPC `fetch failed` (connection error; the host was reachable in the same minute) |
| 4 | RPC test passes | n/a |

Every live test passed at least once. Every failure was an upstream or network fault reported as a failure, never as fabricated or empty-success data. The takeaway for release: **the providers are intermittently slow from this connection**, and the public Solana RPC is the weakest link.

**Secret scan** (the key's value searched in `.next/static`, `.next/server`, `artifacts`, `src`, `tests`): no occurrences. `.env.local` is git-ignored and untracked. Note: my first scan parsed no variables and would have passed falsely; I fixed the parser and re-ran.

---

## 2. Workstream A: hosting and scanner reliability

### Host
**No production host is configured**: no `vercel.json`, Dockerfile or platform config. The only hint is the `TRUSTED_PROXY=vercel` option. The earlier backend report (§9.1) recommends a **single long-lived `next start` process**, and the audit supports that recommendation.

### Time budget

| Measurement | Value |
|---|---|
| Cold RWA scan, production build, fresh process | **33.5 s**, complete |
| Same, next two calls (cache) | 0.02 s |
| Cold, dev server | 49.9 s (partial: one category list timed out) |
| Cold, inside the live test | 68.8 s |
| Failed runs | cut at exactly 45 s (coin-list timeout) |
| Top-volume scan | 5.7 s |

**Worst case, computed from the code** (not measured): coin list 45 s (+ a second 45 s attempt only after a 429), plus categories (3 parallel × 8 categories × up to 2 pages × 15 s ≈ 45–90 s), plus pool lookups (16 tokens, 4 parallel × 15 s = 60 s), plus metadata 15 s. That sums to **about 165–210 s in a pathological provider outage**, above the 120 s `maxDuration`. Observed runs never exceeded 70 s, so this is a tail risk, not a current failure.

### Host limits
- **Vercel, Fluid compute:** default and Hobby maximum **300 s**; Pro maximum 800 s. 120 s fits. Without Fluid compute, limits are far lower, so enable it. Exceeding the limit returns 504 `FUNCTION_INVOCATION_TIMEOUT` ([Vercel limits](https://vercel.com/docs/functions/limitations), [duration config](https://vercel.com/docs/functions/configuring-functions/duration.md)). Re-check these numbers before deploying; they change.
- **Vercel and in-memory state:** the 24 h coin-list store, the 30 s pool cache, the rate limiters and the Jupiter queue are all per instance, and instances recycle. Every cold instance would repeat the 33–70 s coin-list download, and the account-wide Jupiter limit could be exceeded (as documented in the backend report §9.1).
- **Self-hosted `next start`:** no function limit, and memory persists, which is what the 24 h store needs. Any **reverse proxy or CDN in front** needs a read timeout above 130 s. nginx's default is 60 s, which would cut a 50–70 s cold scan.
- **Client side:** the landing preview times out at 130 s, longer than the route's 120 s. The app scanner has no client timeout.

### Reliability tests (all through the real scan path)

| Requirement | Result | Evidence |
|---|---|---|
| Cold / warm | PASS | 33.5 s → 0.02 s; `coinList.source` `fresh` → `cached`, same `fetchedAt` |
| Cache expiry | PASS | re-downloaded after exactly 24 h (`tests/metadataCache.test.ts`) |
| Failed refresh uses last good copy | PASS | served `stale` with reason `timeout`/`invalid_response` and its real `fetchedAt` |
| Back-off after a failed refresh | PASS | no re-download for 5 min; recovers afterwards |
| Failed first download | PASS | scan **fails** with the correct code: timeout, body-read timeout, `upstream_error`, `invalid_response` |
| Never an empty success | PASS | an empty list is rejected and never replaces a good copy |
| Single flight | PASS | concurrent scans produce one download |
| Partial results | PASS | live: 15/16 tokens, with the failing stage reported |
| Stale never presented as fresh | PASS in UI (**simulated state**) | app notice "older copy… 26 h ago… prices, pools and liquidity are live"; landing "· older token list" (`simulated-stale-coinlist-*.png`) |
| Market data not on metadata TTL | PASS | token price re-fetched after 30 s with its own `priceFetchedAt`; pools 30 s |
| Most Traded fallback | PASS (**simulated failure**, earlier round) | preserved |

### Fix C4: scan deadline (needs approval)
Give `scan()` an overall budget of about 100 s. When it is spent, stop starting new upstream requests and return what has loaded as `partial`, with `timeout` issues for what has not. This keeps the answer inside the 120 s route limit on any host and uses the existing partial-result path. Roughly 15 lines in `discovery.ts` plus a test. It changes no calculation.

### Limiter caveat on non-Vercel hosts (in code; not load-tested)
`clientKey()` trusts forwarding headers only when `TRUSTED_PROXY=vercel` (or on Vercel). Anywhere else, **every visitor shares one bucket**: 12 quotes/min and 120 GETs/min for the *whole site*. A demo with several judges clicking at once could see "Too many requests". Choose the host with this in mind, or approve a second supported mode (for example a configurable trusted header). That change is security-sensitive, so I did not touch it.

---

## 3. Workstream B: automatic market updates

**Finding: no automatic updates.** Measured over 75 s on the production build: the scanner made **0** API requests and the token workspace made **0**. Prices were unchanged; only the age labels advanced ("updated 0s ago" → "1 min ago"). This is honest (nothing fakes movement), but a user who leaves a tab open sees frozen prices until they click Refresh.

### Smallest safe implementation (proposal, not built)

1. **Scanner:** a timer calling the *existing* `refresh(mode)`, which already keeps the old rows on screen and only flips a "Refreshing" label. About 10 lines in `Workspace.tsx`.
2. **Token workspace:** `useJson`'s `retry()` blanks the data to a skeleton, so add a silent `reload()` that fetches and swaps data without resetting state. Poll `/api/token/{mint}` only.
3. **Rules:**
   - Poll only while `document.visibilityState === "visible"`; pause when hidden; refresh once on return if the data is older than the interval.
   - Intervals of **90 s (scanner)** and **30 s (token pools)**. These match the server TTLs (30 s pools, 15 s trades), so a poll never gets fresher data than the cache holds.
   - On failure keep the old data, back off ×2 up to 5 min, and show "Last updated Xs ago · retrying".
   - Stop after about 15 minutes with no input.
   - **Never** poll `/api/quote` or the risk endpoint, and never request Jupiter automatically. An existing quote keeps its own timestamp and countdown.
   - Preserve the selected buy/sell pools by address. If a selected pool disappears, show the existing "pool no longer listed" state rather than switching silently.
4. **Provider budget:** one token refresh costs up to about 10 CoinGecko calls uncached (pools 1 + trades 8 + price 1). Ten viewers on different tokens at 30 s is about 200 calls/min, so **check this against your CoinGecko plan's rate limit before enabling**. The shared GET bucket on non-Vercel hosts (§2) is also consumed by polling.
5. **Honesty:** show only real fetch times; no "live" badge unless the last success is under 2× the interval; no animated price ticks.

Effort: about 60 lines plus tests. **Optional for release** (§8).

---

## 4. Workstream C: frontend

### Passed
- **Structure:** one `<h1>`, one `<main>`, no heading-level jumps, no duplicate IDs, no unnamed buttons/links, no unlabelled inputs, every `<table>` has headers, no positive `tabindex`, no images without `alt`. External links use `rel="noreferrer"` (which implies `noopener`).
- **Contrast:** all 22 text/background pairs checked meet WCAG AA (4.5:1). The tightest are `accent` on canvas 4.60, `gain` on soft 4.63 and `muted` on canvas 4.59.
- **Keyboard:** Tab order starts logically through the nav; focus outlines render.
- **Reduced motion** (emulated): `data-fx` unset, no halo, no spotlight, no ripple after a click, section blur `none`, opacity 1, every reveal block visible, **0 running animations**.
- **Responsive** (390 / 820 / 1280 / 1440 × landing, scanner, token): no horizontal overflow on any page (the −15 px is the scrollbar).
- **Branding:** CoinGecko logos load, with initials fallback; the milk palette and tokens are consistent across the landing page, scanner, workspace and dark panels.

### Findings

| ID | Severity | Finding | Evidence | Proposed fix |
|---|---|---|---|---|
| F-UI-1 | **Medium** | The scanner glow writes `--mx/--my` on whole sections, forcing a re-style of everything inside: **17.7 ms of style recalculation per pointer move** against a 16.7 ms frame budget, versus 1.7 ms with no effects and 2.3 ms for the halo alone | `cursorperf.mjs`: halo only 2.3 ms; glow only 18.1 ms | Move the glow into a small clipped overlay element positioned with `transform` (no inherited properties). Halo and ring stay. |
| F-UI-2 | Low | At 820 px the pool table's **Quote status and Buy/Sell columns are off-screen** behind a horizontal scroll (`min-w-[780px]`). The panel's dropdowns still work. | `token-tablet-pools-viewport.png` | Hide "Volume" or "Last trade" below `lg`, or stack the pick buttons under the pool name |
| F-UI-3 | Low | No skip-to-content link; the page title stays "Scanner · PoolSpread" on a token view | a11y audit | Add a skip link; set `document.title` from the symbol |
| F-UI-4 | Info | Cursor effects are decorative. The halo is subtle and the spotlight reads as polish; both are off on touch and under reduced motion. They are not distracting, but F-UI-1 should be fixed before they ship. | | |

The cursor and animation assessment was made from measurements and screenshots, not user testing. Cursor events were synthetic (CDP).

---

## 5. Workstream D: integration and regression

### Passed
- **Token discovery and pool comparison:** live scanner (15 tokens, logos, gaps), pool table with leg tagging, deep links.
- **Exact-pool verification and quote calculation:** live SPCX $250 quotes through Raydium CLMM → Orca Whirlpool were pool-exact on both legs (this audit's wallet run: Not profitable; the earlier run's raw amounts reconcile: 249,022,795 out − 250,000,000 in = −977,205, minus 1,438 network cost = −978,643). A live same-pool quote earlier came back **Unverified** because CoinGecko's freshness lookup failed, which exercised that path for real.
- **Token risk:** live Token-2022 report with grouped findings; recovered from an injected failure through its Retry button.
- **Provider failures and recovery** (injected 502/429 on `/api/quote`, `/api/token`, `/api/token/*/risk`; **simulated**): each shows a specific notice and recovers when the provider returns. A live `/api/token` 502 (after 15 s) also occurred during testing, so that path is exercised by real outages too; its notice was verified through the injected failure.
- **Input and origin guards:** bad mode, limit, mint and address return 400; a POST without or with a foreign origin returns 403.

### Defects (need approval)

| ID | Severity | Defect | Where | Fix |
|---|---|---|---|---|
| D-1 | **Medium** | When pools **fail to load**, the verify panel says "No pool of this token is USDC-paired on a DEX Jupiter can target, so nothing can be verified." That blames the token for a provider outage. | `ExecutionPanel.tsx:89-91` (condition ignores the load error); reproduced with an injected 502 (`sim-token-failure.png`) | Pass the load error in and show "Pools could not be loaded yet" |
| D-2 | **Medium** | When the token-metadata lookup fails, the server swallows it (`handlers.ts:51`, `.catch(() => null)`) and the UI says **"No CoinGecko token price"**; the name and logo also disappear silently. This reads as "the token has no price". | shown in two live captures (SPCX has a price, and later calls returned one), so the cause is inferred from the code path, not proven for those captures | Additive `metaStatus`/error code on the token response; UI: "Token price unavailable (provider timeout)". A pre-existing weakness, carried through the metadata refactor. |

Neither affects a quote or a classification (those come from pool and Jupiter data), but both break the rule "no misleading indicators".

---

## 6. Wallet, security and dependencies

- **Wallet** (mock Wallet Standard provider, **simulated; no real extension was available**): the modal lists the wallet, connect shows `9WzD..AWWM`, the taker field uses that key, and the quote request body contains `mint, buyPool, sellPool, sizeUsd, taker` only. The mock's signing function was called **0 times**; a source search finds no signing or sending call in `src`. Disconnect resets the UI.
- **Security headers:** none are set. `X-Powered-By: Next.js` is exposed. Missing: CSP, `X-Content-Type-Options`, frame protection, `Referrer-Policy`, `Permissions-Policy`. Proposed (needs approval): `nosniff`, `frame-ancestors 'none'`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader: false`; add CSP in report-only mode first because the wallet adapter needs careful allowances. **Low–Medium.**
- **Dependencies:** `npm audit --omit=dev`: 16 **moderate**, 0 high, 0 critical. All trace to one transitive `uuid` advisory under `@solana/web3.js` (via `jayson`); no fix exists. The vulnerable path (a buffer passed to uuid v3/v5/v6) is not used: `jayson` calls `uuid().v4()` with no arguments. **Accepted and documented.**
- **Public Solana RPC:** unreliable here (`fetch failed` in one live run; holder concentration is "Unavailable" with it). A private `SOLANA_RPC_URL` is needed for production.

---

## 7. Confirmed blockers and severity

| Severity | Item | Release effect |
|---|---|---|
| **High** (decision) | No host chosen; serverless instances lose the 24 h cache and share no limiter; non-Vercel hosts share one rate bucket | Gate: decide before deploying |
| **High** (config) | Public Solana RPC only | Holder data missing and risk checks flaky; set a private RPC |
| **Medium** | D-1 and D-2: misleading failure statements | Fix before release |
| **Medium** | Scan can theoretically exceed 120 s (C4) | Fix, or guarantee a host/proxy limit ≥ 130 s |
| **Medium** | F-UI-1: glow costs about 18 ms per pointer move | Fix before release, or ship the halo only |
| Low–Medium | No security headers | Add the basic set |
| Low | F-UI-2 (tablet columns), F-UI-3 (skip link, title), stale README deep link | Should fix |
| Info | 16 moderate transitive advisories (unused path); no auto-refresh | Accepted / optional |

**Not blockers:** nothing in pricing, quote chaining, pool-identity checks, classification or BigInt amounts. `not_profitable` and `unverified` have both been produced by live quotes and rendered correctly. `verified_positive` is covered by offline fixtures only: it has **never appeared in a live quote**, and its rendering was not captured in this audit. That matches the product's own finding (no positive pairing in about 45 tested), but it means that outcome's UI has had the least real-world exposure.

---

## 8. Fixes awaiting your approval

| Fix | Scope | Files |
|---|---|---|
| **F1** Scan deadline (C4) | backend, about 15 lines + test | `discovery.ts` |
| **F2** Metadata failure honesty (D-2) | additive response field + UI text | `handlers.ts`, `clientTypes.ts`, `TokenWorkspace.tsx` |
| **F3** Pool-load failure message (D-1) | UI text | `ExecutionPanel.tsx`, `TokenWorkspace.tsx` |
| **F4** Cursor glow performance (F-UI-1) | CSS + `CursorFX.tsx` | |
| **F5** Basic security headers | config | `next.config.ts` |
| **F6** Tablet table, skip link, page title, README | UI/docs | |
| **F7** Auto-refresh (§3) | optional, about 60 lines + tests | `Workspace.tsx`, `TokenWorkspace.tsx` |

None of these change financial calculations or Jupiter logic.

---

## 9. Recommended execution order and remaining steps

1. **Decide the host** (recommended: one long-lived Node process, no autoscaling, with a proxy timeout above 130 s). On Vercel instead, enable Fluid compute, accept per-instance caches, and consider the shared-limiter option from the backend report.
2. **Approve F1–F6** (and F7 if you want live prices). I implement them with tests, then re-run the gates.
3. **Set environment variables:** `COINGECKO_PRO_API_KEY`, a private `SOLANA_RPC_URL`, `TRUSTED_PROXY` (`vercel` only on Vercel), and optionally `JUPITER_API_KEY` / `JUPITER_RPS`.
4. **Fix the README:** the deep link is `/app#<mint>`, not `/#<mint>`; add a deploy section covering the 120 s route, the proxy timeout and the env vars. There is also **no LICENSE file**; decide one before submission.
5. **Deploy a preview, then re-verify there:** a cold tokenized-asset scan (expect 30–70 s), the route limit is honoured, response headers, real client-IP handling, and the live test suite pointed at it.
6. **Test a real wallet** (Phantom or Solflare): connect, public-key quote, disconnect. Test on a real phone.
7. **Commit.** All 28 changed paths are uncommitted; the repo has only the initial commit. This happens only when you say so.
8. **Submission package:** the repo or URL, the README, a short demo (landing → scanner → token → quote → outcome), and the reports (`BACKEND_ACCEPTANCE_REPORT.md`, `FRONTEND_FINAL_REFINEMENT_REPORT.md`, this file). The honest framing is the product's strength: *a price gap isn't a trade*; the validation found no positive quoted pairing in about 45 tested.

---

## 10. What this audit did not cover

- **Real wallet extension, real phone, Firefox, Safari**: all browser testing was headless Edge; cursor input was synthetic.
- **Screen readers**, and any user testing of the effects.
- **Load testing**: rate-limit behaviour and CoinGecko budget under concurrent use are from code and arithmetic.
- **A deployed environment**: host limits are from documentation, not tested on a host.
- **Simulated states**, labelled throughout: provider failures, the stale-metadata notice, the mock wallet. They test the app's handling, not real outages or a real wallet.

## Evidence index
`artifacts/frontend-release/` (tablet and phone captures) · `artifacts/frontend-milk/` (`sim-*`, `simulated-*`, `wallet-*-simulated.png`, scanner and risk captures) · `artifacts/frontend-final/` (earlier round, including `log-rwa-scan-502.txt`).


## Addendum (2026-12-15, after the release pass)

Status of the fixes proposed here: F1 (240 s deadline, client timeouts 270 s), F2, F3, F4, F5, F6 and the Railway client-IP mode are implemented and tested; F7 (automatic updates) is implemented and enabled, with a daily quota governor. The NO-GO/CONDITIONAL items about the host are resolved by the Railway deployment: a cold scan on the live service takes about 5 s. Evidence and remaining limitations: `RELEASE_FIXES_REPORT.md`, `RAILWAY_DEPLOYMENT_REPORT.md`. Still open: LICENSE choice, real-wallet and real-phone tests, committing the work.
