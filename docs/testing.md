# Testing and verified results

## Verified results

Each row names its environment. Counts belong to their own suite. Evidence is in the reports listed under [Repository guide](#repository-guide); screenshots are in `artifacts/`.

| Check | Environment | Result | Evidence |
|---|---|---|---|
| Automated test suite (offline, recorded live fixtures) | Local, Node 24 | **175 passed, 4 skipped** (the 4 live-only tests), 17 files | `npm test`, re-run 15 Dec 2026 |
| Live tests: RWA scan, most-traded scan with SOL price, Solana RPC mint inspection, live Jupiter two-leg quote | Local against live CoinGecko, Jupiter and Solana RPC | **4/4 passed** (27 s) on the last run; an earlier run the same evening failed the RWA scan while the local connection was crawling (the scan correctly reported *failed*, not empty) | `LIVE=1 npm test` |
| TypeScript, ESLint, production build | Local | clean, clean, clean | `npm run typecheck`, `npm run lint`, `npm run build` |
| Production build on Linux | Railway builder, Node 22.23.5 | built and started; health check 200 | `deployment.md` |
| Cold tokenized-asset scan (first request after deploy, full coin-list download) | Production | **16/16 tokens, 15 groups, `complete`, 5.7 s** | `deployment.md` §3 |
| Warm scan; Most Traded scan | Production | 1.7 s; 2.4 s, 16/16, `complete` | same |
| Restart with the persisted coin list | Production | coin list reported `cached` with the identical original download time; first scan 5.0 s | same |
| Re-check (read-only, before publishing) | Production, measured from a slow client connection | both scans `complete`, 16/16, 15 and 6 groups, no issues; 8.9 s and 8.7 s end to end | 15 Dec 2026 22:17 UTC |
| Live quote, SPCX, $250, Raydium CLMM to Orca | Production API | **`not_profitable`**: net -829,110 raw USDC units (-33.1 bps); sell input equal to buy output exactly | `deployment.md` §3 |
| Live quote with a stale sell pool | Production API | **`unverified`** (`stale_pool`), as designed | same |
| Live quote in the browser, SPCX, $250 | Production UI | **`not_profitable`**: $249.38 back, -$0.6188 (-24.7 bps) | `artifacts/railway-production/quote-outcome-live.png` |
| `verified_positive` outcome | Anywhere live | **Never observed.** Covered only by a synthetic unit test | `tests/twoLeg.test.ts` |
| Security headers | Production | CSP, HSTS, nosniff, frame denial, referrer and permissions policies present; no `X-Powered-By` | `curl -I`, re-checked 15 Dec 2026 |
| Client-IP rate limiting | Production | forged `X-Real-IP` / `X-Forwarded-For` discarded by the edge; 200 parallel requests: 143 refused with 429; a forged header did not reset the limit; recovered after 60 s | `deployment.md` §2 |
| Cross-origin quote request | Production | 403 | same |
| Browser run: landing, scanner, token page, risk panel | Production, headless Edge | 15 scanner rows, 15/15 logos loaded, dynamic page titles, **0 console errors** (so no CSP violations) | `artifacts/railway-production/` |
| Wallet flow | Production, headless Edge, **mock** Wallet Standard provider | connect, quote with the connected public key (request body: `mint, buyPool, sellPool, sizeUsd, taker`), **0 sign calls**, disconnect | same; this is not a real-wallet test |
| Responsive layout | Local production build and production | no horizontal overflow at 1440, 820 and 390 px; tablet and phone use a card list | `artifacts/release-final/` |
| Accessibility basics | Local production build | skip link first in tab order; reduced motion turns off animations; 22 colour pairs meet WCAG AA contrast | manual browser checks during release testing (not recorded as repository artifacts) |

**Not verified:** a real wallet extension (Phantom, Solflare), a physical phone, Firefox and Safari, and any live `verified_positive` result.

---
