# PoolSpread

**A price gap isn't a trade.** PoolSpread shows Solana traders whether the price difference between two liquidity pools survives a real execution check at their trade size.

The same Solana token often trades in several pools: Raydium, Orca, Meteora and others. Their displayed prices drift apart, and screeners show that gap as if it were an opportunity. But a displayed price is only where the *last* trade happened. Fees, price impact, thin liquidity, stale pools and routing all sit between that number and what a trade actually returns. PoolSpread separates the two. It finds the tokens whose pools disagree, compares those pools, and then asks Jupiter for live quotes of both legs of a round trip (buy in pool A, sell in pool B) at a size you choose, proving that each quote is routed through the pool you picked. The answer is one of three outcomes, and in practice it is usually *not profitable*. PoolSpread is built to say so.

It is for traders sizing a cross-pool trade, LPs and analysts checking how much displayed liquidity is really tradeable, and anyone who wants to see the cost behind a quoted spread before they act. PoolSpread produces quotes only. It never signs, sends or executes a transaction, and it never asks for a private key.

**[Open the live app](https://poolspread-production.up.railway.app)** · [How it works](#experience-poolspread) · [How CoinGecko API is used](#how-coingecko-api-is-used) · [How Solana is used](#how-solana-is-used) · [Verified results](#verified-results) · [Run it](#getting-started) · [Demo video](#links)

![PoolSpread landing page with the live tokenized-asset scan](artifacts/railway-production/landing-desktop.png)
*The live landing page. The scan card is real CoinGecko data fetched when the page loaded: tokenized stocks on Solana, their pool counts (listed / comparable), the observed gap and liquidity.*

| | |
|---|---|
| **Track** | Long Tail hackathon (CoinGecko API x Superteam): Trading & Financial Markets |
| **Live app** | https://poolspread-production.up.railway.app (Railway; landing `/`, scanner `/app`, token deep link `/app#<mint>`) |
| **Built** | During the hackathon, 13 to 15 December 2026. The repository began as an empty Create Next App on 13 December; every feature described here was built after that. |
| **Status** | Deployed and verified on production on 15 December 2026. No live quote has ever come back `verified_positive` (see [Verified results](#verified-results)). |

---

## Experience PoolSpread

The whole workflow takes about a minute on the live site. Use any **public** Solana address to quote; nothing is signed.

| # | You do | You see | What the system does |
|---|---|---|---|
| 1 | Open **Explore the scanner** (`/app`) | Tokens that trade in two or more pools, with logo, median price, pools listed / comparable, observed gap and total liquidity. Switch between **Tokenized assets** and **Most traded** | `GET /api/scan`: discovers tokens through CoinGecko, fetches every token's Solana pools, flags each pool, computes the gap from comparable pools only, and reports the scan as `complete`, `partial` or `failed` |
| 2 | Click a token | The token workspace (deep-linkable at `/app#<mint>`): identity, CoinGecko token price with its age, and a summary of pools, quotable pairs, liquidity, volume and observed gap | `GET /api/token/<mint>`: pools, token metadata and price, plus last-trade freshness for the 8 most active pools |
| 3 | Read the pool table | Each pool's last-trade price and its distance from the median in bps, liquidity, 24 h volume, last-trade age, and a quote status: *Quotable*, *Not USDC-paired* or *DEX not quotable* | Flags computed server-side: inactive, low liquidity (< $20k), price outlier (> 500 bps from the median), non-USDC quote asset, DEX without a Jupiter route label |
| 4 | Press **Buy** on one pool and **Sell** on another | The rows are tagged *BUY LEG* and *SELL LEG*; the execution panel selects the same pools | Only quotable pools can be chosen. Pool addresses are resolved on the server from CoinGecko, never trusted from the client |
| 5 | Choose a size ($100, $250, $1,000, $5,000 or any amount from $10 to $100,000) | The amount in USDC | The client and the server apply the same size rule (tested) |
| 6 | Connect a wallet or paste a public address | *Quote as:* the shortened address | Jupiter builds quotes for a specific taker. Only the public key is read |
| 7 | Press **Get live quotes** | Progress stages: requesting the buy quote, verifying the buy pool, requesting the sell quote, verifying the sell pool, calculating | `POST /api/quote`: a Jupiter quote for USDC to token through the buy pool, then token to USDC for **the exact raw token amount** the first leg returns |
| 8 | Watch the verification steps | "Route goes 100% through the selected pool" for each leg | Each route must be a single hop carrying 100% of the swap through the CoinGecko pool address. Anything else is rejected |
| 9 | Read the outcome | **Verified positive**, **Not profitable** or **Unverified**, with what you pay, the tokens the buy leg returns, what the sell leg returns, the quoted round trip, the estimated network cost, the estimated result in USD and bps, and a 30-second validity timer. *Technical evidence* shows raw amounts and routes | Pure BigInt classification (see [Core engineering](#core-engineering)) |
| 10 | Scroll to **Understand the token** | Token program (SPL or Token-2022), decimals, supply, mint and freeze authorities, Token-2022 extensions and holder concentration, grouped as *Needs attention*, *Issuer controls* and *Good to know* | `GET /api/token/<mint>/risk`: reads the mint account from Solana RPC and parses it |

Optional: **Round-trip test: 3 most liquid pools** (`POST /api/compare`) quotes a buy-then-sell round trip through each of the three most liquid quotable pools, showing how much of each pool's displayed liquidity is tradeable at your size.

The scanner refreshes itself every 90 seconds and a token page every 30 seconds, only while the tab is visible and in use. Quotes are never requested automatically.

| Scanner | Token workspace, pool comparison and a live quote outcome |
|---|---|
| ![Scanner with tokenized assets, logos, pool counts and observed gaps](artifacts/railway-production/scanner-desktop.png) | ![SPCX workspace: twelve pools compared, Raydium CLMM as buy leg, Orca as sell leg, and a Not profitable outcome](artifacts/railway-production/quote-outcome-live.png) |
| Production, 15 Dec 2026. Real CoinGecko data. | Production, 15 Dec 2026. The quote is a real Jupiter response: $250 in, $249.38 back, an estimated result of -$0.6188 (-24.7 bps). The connected wallet is a **mock** Wallet Standard provider used for automated testing, holding only a public key. |

![SPCX permissions and risk context read from the mint account](artifacts/railway-production/risk-desktop.png)
*Production, 15 Dec 2026: the token-risk panel for a Token-2022 tokenized stock. Active permissions are shown as capabilities of the issuer, not as evidence of wrongdoing.*

---

## What makes PoolSpread different

Most tools stop at the first row of this table. PoolSpread treats each row as a separate claim and only moves down when the evidence supports it.

| Level | What it is | Where it comes from | What it does *not* tell you |
|---|---|---|---|
| **Displayed price difference** | Two pools showing different last-trade prices | CoinGecko on-chain pool data | Anything about execution: a pool that has not traded for an hour shows an hour-old price |
| **Observed gap** | Highest vs lowest last-trade price across *comparable* pools only, in bps | `src/lib/discovery.ts`, `src/components/scanMath.ts` | Whether you could capture it. It is labelled "not a tradeable profit" wherever it appears |
| **Executable quote result** | What Jupiter says you would receive, for both legs, at your size, with leg 2 sized to leg 1's exact output | Jupiter Swap API V2 `/build` | That the quote went through *your* pools. Jupiter's `dexes` filter restricts a DEX, not a pool |
| **Exact-pool verification** | Proof from the route plan that each leg is one 100% hop through the chosen pool address | `src/lib/poolIdentity.ts` | That a later execution will match: quotes are snapshots and the two legs would be separate transactions |
| **Outcome** | `verified_positive`, `not_profitable` or `unverified` | `src/lib/twoLeg.ts` | Profit. Even `verified_positive` only means the two quotes, minus estimated network cost, were positive at that moment |

A *comparable* pool is USDC-paired, on a DEX Jupiter can target, active in the last 24 hours, and within 500 bps of the median USDC price. Everything else is still listed with its flag, but it never feeds the gap. This is why the scanner sometimes shows "Needs 2+ pools" instead of a number: the honest answer is that there is nothing to compare.

**An observed gap is not a profit.** In the validation run before this build (around 45 two-leg pairings across tokenized assets on 14 December 2026) no quoted round trip was positive: typical pool fees (14 to 26 bps a leg) exceeded the real cross-pool gaps. Every live quote observed since has been `not_profitable` or `unverified`. PoolSpread is useful precisely because it shows that cost before anyone trades on a screener number.

---

## How CoinGecko API is used

CoinGecko is the product's data backbone: every token, pool, price, logo and freshness signal on screen comes from it. All calls go to the CoinGecko Pro API (`https://pro-api.coingecko.com/api/v3`) from the server, with the key in an `x-cg-pro-api-key` header that never reaches the browser.

| Endpoint | Used for | Cache | Source |
|---|---|---|---|
| `/coins/list?include_platform=true` | Maps CoinGecko coin ids to Solana mint addresses (about 20,800 coins, only Solana mints kept) | 24 h last-known-good, single-flight, optional disk copy | `solanaCoinMints` in `src/lib/coingecko.ts` |
| `/coins/markets?category=<cat>&per_page=250` | Tokenized-asset discovery across 8 categories: `xstocks-ecosystem`, `ondo-tokenized-assets`, `tokenized-stock`, `tokenized-gold`, `real-world-assets-rwa`, `tokenized-treasuries`, `tokenized-exchange-traded-funds-etfs`, `tokenized-commodities` | 1 h | `rwaTokensDetailed` |
| `/onchain/networks/solana/pools` | **Most traded** discovery (top pools by 24 h volume, 2 pages) | 60 s | `topPoolsDetailed` |
| `/onchain/networks/solana/tokens/{mint}/pools` | Every pool for a token: DEX, base/quote mints, last-trade price, liquidity, volume, transaction counts | 30 s | `tokenPoolsDetailed`, `tokenPools` |
| `/onchain/networks/solana/pools/{pool}/trades` | Pool freshness (time of the latest trade); a pool with no trade in 30 minutes makes a quote `unverified` | 15 s | `poolLastTrade`, `poolFreshness` |
| `/onchain/networks/solana/tokens/multi/{mints}` | Names, symbols, decimals, CoinGecko ids, **logos** (matched by mint, never by ticker) and the token price | identity 6 h (bounded LRU, 2,000 entries); price 30 s with its own timestamp | `tokenIdentities`, `tokenMetaLive` |
| `/simple/price?ids=solana&vs_currencies=usd` | SOL price for the network-cost estimate | 30 s | `solUsd` |

Two rules keep the data honest. **Metadata caching never extends to market data**: the 24-hour coin list and 6-hour identity cache hold names, mints and logos only, while pools, trades and prices are refetched on their own short windows (tested in `tests/metadataCache.test.ts`). And **a provider failure is never presented as an absence of data**: a failed trades request makes freshness *unknown* rather than *stale*, and a failed price lookup is reported as a failure rather than as "no price" (`tests/final.test.ts`).

CoinGecko is credited wherever its data appears: "Powered by CoinGecko API" on the landing scan, "Market and on-chain pool data by CoinGecko and GeckoTerminal" on the scanner, and "On-chain pool data from GeckoTerminal via the CoinGecko API" on each token page, each linking to the source. The API responses also carry an `attribution` object.

## How Solana is used

| Integration | What it does | Implementation |
|---|---|---|
| **Solana on-chain market data** | The entire product works on Solana pools and SPL / Token-2022 mints, through CoinGecko's `solana` network | `src/lib/coingecko.ts`, `src/lib/discovery.ts` |
| **Jupiter (Solana's swap aggregator)** | Builds the buy and sell quotes against real Solana liquidity, restricted to the chosen DEX, with `dynamicSwap=false` so the venue stays identifiable, for a real taker address | `src/lib/jupiter.ts`, `src/lib/quoteService.ts` |
| **Solana RPC (`@solana/web3.js`, `@solana/spl-token`)** | Reads the mint account: program (SPL Token or Token-2022), decimals, supply, mint and freeze authority, every Token-2022 extension (with plain-language meanings), and holder concentration from `getTokenLargestAccounts` | `src/lib/solana.ts` |
| **Solana wallets (Wallet Standard)** | Connect Phantom, Solflare or any Wallet Standard wallet to quote as your own address. Only `publicKey` is read; the app contains no signing code (a test fails if signing, sending or Blink code appears) | `src/components/Providers.tsx`, `tests/security.test.ts` |
| **Network cost** | Estimated in lamports from Solana's 5,000-lamport base fee per signature plus each quote's priority fee (compute-unit price x an assumed 400,000 CU a leg), converted with CoinGecko's SOL price and rounded up | `src/lib/costs.ts` |

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    L["Landing<br/>live scan preview"]
    A["/app<br/>scanner, token workspace,<br/>execution panel, risk panel"]
    W["Wallet Standard wallet<br/>(public key only)"]
  end
  subgraph Server["Next.js route handlers (Railway, one Node process)"]
    S["GET /api/scan"]
    T["GET /api/token/[mint]"]
    R["GET /api/token/[mint]/risk"]
    Q["POST /api/quote<br/>POST /api/compare"]
    G["Validation, same-origin check,<br/>rate limits, sanitised errors"]
  end
  subgraph Logic["src/lib"]
    D["discovery.ts<br/>scan, flags, observed gap,<br/>240 s budget"]
    C["coingecko.ts<br/>caches, last-known-good,<br/>single-flight"]
    J["jupiter.ts + quoteService.ts<br/>serialized queue, leg chaining"]
    P["poolIdentity.ts + twoLeg.ts<br/>exact-pool proof, BigInt outcome"]
    SO["solana.ts<br/>mint inspection"]
  end
  CG[("CoinGecko Pro API<br/>/coins + /onchain")]
  JU[("Jupiter Swap API V2<br/>/build")]
  RPC[("Solana RPC")]
  L & A -->|same-origin fetch| G
  W -.->|public key| A
  G --> S & T & R & Q
  S --> D --> C --> CG
  T --> C
  Q --> J --> JU
  Q --> P
  Q --> C
  R --> SO --> RPC
```

The browser talks only to its own origin (the Content-Security-Policy enforces `connect-src 'self'`). Every provider key, every pool address used in a quote and every calculation lives on the server.

| Technology | Product responsibility | Actual implementation | Verification |
|---|---|---|---|
| **CoinGecko Pro API** (`/coins`) | Find tokenized assets and map them to Solana mints | Coin list with a 45 s timeout, 24 h last-known-good copy, single-flight refresh; 8 market categories | `tests/metadataCache.test.ts` (16), `tests/final.test.ts`; live cold scan on production |
| **CoinGecko on-chain data (GeckoTerminal)** (`/onchain/networks/solana`) | Pools, prices, liquidity, volume, trades, token identity and logos | Zod-validated parsing; rows missing required relationships are counted as `incomplete_pool_data`, not dropped silently | `tests/coingecko.test.ts`, `tests/final.test.ts`, `tests/gapConsistency.test.ts`, `tests/logo.test.ts` |
| **Jupiter Swap API V2** (`/build`) | Executable buy and sell quotes | One serialized queue (keyless 0.5 RPS: 2.3 s between calls); `dexes=<label>`, `dynamicSwap=false`, 50 bps slippage; an optional `maxAccounts` ladder to narrow routes; only successful quotes cached, for 8 s | `tests/jupiter.test.ts`, `tests/twoLeg.test.ts`, `tests/audit.test.ts`; live quotes on production |
| **Solana RPC** | Token permissions and holder concentration | `getAccountInfo` on the mint, SPL / Token-2022 parsing with extensions; a rate-limited holder lookup returns the mint report with a note instead of failing | `tests/solana.test.ts` (recorded mainnet accounts); live RPC test |
| **Next.js 16 (App Router), React 19, Tailwind v4** | Pages, route handlers, UI | Thin handlers in `src/app/api`, logic in `src/lib/api/handlers.ts`; client and server share types, and client files may import server modules only as types | `tests/api.test.ts`, `tests/contract.test.ts`, `tests/security.test.ts` |
| **Railway** | Hosting | One long-lived `next start` service, a 500 MB volume for the coin list, `/api/health` check | `RAILWAY_DEPLOYMENT_REPORT.md` |

---

## Core engineering

**1. Exact pool identity.** Jupiter's `dexes` parameter restricts a DEX label, not a pool: a request limited to "Orca" can still route through any Orca pool, or split across several. So PoolSpread inspects the returned `routePlan`. A leg is *pool-exact* only if the route has exactly one hop, the hop carries 100% (10,000 bps) of the swap, its `ammKey` equals the CoinGecko pool address, its mints match the requested direction, and it contains no Dynamic Swap step. Anything else is *DEX-restricted* and the outcome becomes `unverified` with reason `wrong_amm` (`src/lib/poolIdentity.ts`; 7 tests on recorded live routes in `tests/poolIdentity.test.ts`). To give exact routes a chance, the quoter can retry with progressively smaller `maxAccounts`; it stops at the first pool-exact result, stops immediately on a rate limit, and never substitutes another pool (`tests/jupiter.test.ts`). *Trade-off:* some valid but multi-hop routes are rejected, so the product reports fewer results, never wrong ones.

**2. Raw amounts and BigInt.** Every on-chain amount stays an integer in its smallest unit. Jupiter's amounts are parsed into `bigint` and kept as strings on the wire; sizes in USDC become raw units with exact decimal conversion (`src/lib/money.ts`, tested beyond 2^53). Basis points are computed from integers. Floating point appears only in display formatting and in CoinGecko's own prices.

**3. Quote chaining.** The buy leg quotes USDC to token for your exact size. The sell leg then quotes token to USDC for **exactly** the raw `outAmount` of the buy leg, with no rounding (`src/lib/quoteService.ts`). The evaluator re-checks the chain: buy input equals the requested size, sell input equals buy output, the mints connect, outputs are positive. A break makes the result `unverified` (`invalid_quote`). The quote's 30-second validity is anchored to the *older* of the two leg quotes, so a cached leg cannot make a pair look newer than it is (`tests/audit.test.ts` C3).

**4. Outcome classification.** `evaluateTwoLeg` (`src/lib/twoLeg.ts`) is a pure function:
- quoted round trip = sell output - input (pool fees are already inside both outputs and are never deducted twice);
- net result = quoted round trip - estimated network cost;
- `verified_positive` only if both legs are valid, pool-exact, correctly chained, both pools traded in the last 30 minutes, the SOL price (for network cost) is known, and the net result is above zero;
- `not_profitable` if all of that holds and the net is zero or below;
- `unverified` otherwise, with reasons: `no_route`, `insufficient_liquidity`, `stale_pool`, `freshness_unknown`, `wrong_amm`, `invalid_quote`, `rate_limited`, `upstream_error`, `unsupported_quote_asset`, `unsupported_dex`.

A worst-case figure uses the sell leg's slippage floor. Eight tests cover the branches on a recorded GLDx quote, including a synthetic positive case: `verified_positive` exists in the code and the tests, but it has never appeared live.

**5. Pool comparability and the observed gap.** Pools are deduplicated by address, grouped by base mint and flagged (`src/lib/discovery.ts`). The outlier test uses the median of USDC-quoted prices and a 500 bps window; the observed gap is `(max / min - 1)` across comparable pools, rounded to 0.1 bps, and needs at least two of them. The scanner, the landing preview and the token page use one shared methodology (`src/components/scanMath.ts`). An earlier inconsistency, where a token showed 748.2 bps in the scanner and 48.2 bps on its page, was traced to two different pool sets and is now a regression test on the real pool data (`tests/gapConsistency.test.ts`).

**6. Metadata caching versus live market data.** Slow-changing metadata and fast-moving market data have separate caches with different rules. The coin list lives in a last-known-good store (`src/lib/lastGood.ts`): *fresh* when just downloaded, *cached* within 24 hours, *stale* when a refresh failed and the previous copy is served with the failure reason and its real age. A failed refresh never replaces a good copy and never counts as an empty success, and after a failure the stale copy is served for 5 minutes instead of retrying a slow download on every request. Market data (pools 30 s, trades 15 s, prices 30 s) never rides on those caches. With `DATA_DIR` set, the coin list is also saved to disk (validated, atomically replaced, original download time preserved), so a restarted service skips the 20,800-coin download.

**7. Single flight and concurrency.** Concurrent requests share one coin-list download, one in-flight request per cache key, and one scan per identical query. Nothing is reused after it settles, so a scan's `fetchedAt` always reflects real data. CoinGecko fan-out is bounded (4 token lookups at a time, 3 categories at a time), and all Jupiter traffic goes through one serialized queue. *Trade-off:* a single process holds this state, which suits one service but would need a shared store to scale out.

**8. Partial scans, never silent ones.** A scan reports how many tokens were scanned, succeeded and failed, and lists every issue with its stage (discovery, tokenized-asset lists, pool lookups, metadata) and code (`rate_limited`, `timeout`, `upstream_error`, `invalid_response`, `not_configured`, `incomplete_pool_data`). Each scan has a 240-second budget: work still running at the deadline becomes a `timeout` issue, and work not yet started is never started. If tokenized-asset discovery fails, the app shows the Most Traded scan instead and says so ("Showing Most Traded instead"). 13 scan-status tests in `tests/final.test.ts` and 5 deadline tests in `tests/release.test.ts`.

**9. Security boundaries.** Keys are read only in `src/lib/env.ts`, and a test fails if any other module reads `process.env` or if a `NEXT_PUBLIC_` variable appears. Quote requests must be same-origin JSON under 2 KB with strictly validated fields (base58 mints, a size of $10 to $100,000 with at most two decimals, no unknown fields), and pools are looked up server-side in the token's CoinGecko group, so a client cannot inject a pool. Errors never echo upstream bodies, URLs or keys. Rate limits: 120 reads a minute per client; 12 quotes a minute per client and 40 a minute overall; quotes are refused with 503 when 12 Jupiter jobs are already waiting. On Railway the client is identified only by `X-Real-IP`, which the edge overwrites (verified on production). Responses carry a CSP, HSTS, `nosniff`, `X-Frame-Options: DENY`, a referrer policy and a permissions policy. A vulnerable native dependency (`bigint-buffer`, GHSA-3gc7-fjrx-p6mg) is replaced by a bounds-checked pure-JS build in `vendor/`.

**10. Quota discipline.** Automatic refreshes carry an `x-ps-poll` header and pause with `poll_paused` once the server has made 10,000 CoinGecko calls in a UTC day (about 60% of a 500,000-call monthly plan), while a person pressing Refresh is never blocked. Polling stops in hidden tabs and after 10 minutes of inactivity, and backs off up to 5 minutes after failures.

---

## Verified results

Each row names its environment. Counts belong to their own suite. Evidence is in the reports listed under [Repository guide](#repository-guide); screenshots are in `artifacts/`.

| Check | Environment | Result | Evidence |
|---|---|---|---|
| Automated test suite (offline, recorded live fixtures) | Local, Node 24 | **175 passed, 4 skipped** (the 4 live-only tests), 17 files | `npm test`, re-run 15 Dec 2026 |
| Live tests: RWA scan, most-traded scan with SOL price, Solana RPC mint inspection, live Jupiter two-leg quote | Local against live CoinGecko, Jupiter and Solana RPC | **4/4 passed** (27 s) on the last run; an earlier run the same evening failed the RWA scan while the local connection was crawling (the scan correctly reported *failed*, not empty) | `LIVE=1 npm test`, `RELEASE_FIXES_REPORT.md` |
| TypeScript, ESLint, production build | Local | clean, clean, clean | `npm run typecheck`, `npm run lint`, `npm run build` |
| Production build on Linux | Railway builder, Node 22.23.5 | built and started; health check 200 | `RAILWAY_DEPLOYMENT_REPORT.md` |
| Cold tokenized-asset scan (first request after deploy, full coin-list download) | Production | **16/16 tokens, 15 groups, `complete`, 5.7 s** | `RAILWAY_DEPLOYMENT_REPORT.md` §3 |
| Warm scan; Most Traded scan | Production | 1.7 s; 2.4 s, 16/16, `complete` | same |
| Restart with the persisted coin list | Production | coin list reported `cached` with the identical original download time; first scan 5.0 s | same |
| Re-check (read-only, before publishing) | Production, measured from a slow client connection | both scans `complete`, 16/16, 15 and 6 groups, no issues; 8.9 s and 8.7 s end to end | 15 Dec 2026 22:17 UTC |
| Live quote, SPCX, $250, Raydium CLMM to Orca | Production API | **`not_profitable`**: net -829,110 raw USDC units (-33.1 bps); sell input equal to buy output exactly | `RAILWAY_DEPLOYMENT_REPORT.md` §3 |
| Live quote with a stale sell pool | Production API | **`unverified`** (`stale_pool`), as designed | same |
| Live quote in the browser, SPCX, $250 | Production UI | **`not_profitable`**: $249.38 back, -$0.6188 (-24.7 bps) | `artifacts/railway-production/quote-outcome-live.png` |
| `verified_positive` outcome | Anywhere live | **Never observed.** Covered only by a synthetic unit test | `tests/twoLeg.test.ts` |
| Security headers | Production | CSP, HSTS, nosniff, frame denial, referrer and permissions policies present; no `X-Powered-By` | `curl -I`, re-checked 15 Dec 2026 |
| Client-IP rate limiting | Production | forged `X-Real-IP` / `X-Forwarded-For` discarded by the edge; 200 parallel requests: 143 refused with 429; a forged header did not reset the limit; recovered after 60 s | `RAILWAY_DEPLOYMENT_REPORT.md` §2 |
| Cross-origin quote request | Production | 403 | same |
| Browser run: landing, scanner, token page, risk panel | Production, headless Edge | 15 scanner rows, 15/15 logos loaded, dynamic page titles, **0 console errors** (so no CSP violations) | `artifacts/railway-production/` |
| Wallet flow | Production, headless Edge, **mock** Wallet Standard provider | connect, quote with the connected public key (request body: `mint, buyPool, sellPool, sizeUsd, taker`), **0 sign calls**, disconnect | same; this is not a real-wallet test |
| Responsive layout | Local production build and production | no horizontal overflow at 1440, 820 and 390 px; tablet and phone use a card list | `artifacts/release-final/` |
| Accessibility basics | Local production build | skip link first in tab order; reduced motion turns off animations; 22 colour pairs meet WCAG AA contrast | `FINAL_RELEASE_READINESS_REPORT.md`, `RELEASE_FIXES_REPORT.md` |

**Not verified:** a real wallet extension (Phantom, Solflare), a physical phone, Firefox and Safari, and any live `verified_positive` result.

---

## Getting started

**Requirements:** Node.js 22.12 or newer (developed on 24.23), npm, and a CoinGecko API key with on-chain (Pro) access. Jupiter works without a key; Solana RPC defaults to the public mainnet endpoint.

```bash
git clone https://github.com/osodotsol/poolspread.git && cd poolspread
npm ci                          # .npmrc sets legacy-peer-deps (wallet-adapter peer ranges predate React 19.3)
cp .env.example .env.local      # then set COINGECKO_PRO_API_KEY in .env.local
npm run dev                     # http://localhost:3000   landing /, scanner /app, deep link /app#<mint>
```

Verify the build:

```bash
npm test                        # 175 passed, 4 skipped (offline, recorded fixtures; no key needed)
npm run typecheck               # clean
npm run lint                    # clean
npm run build                   # production build
LIVE=1 npm test                 # optional: also hits live CoinGecko, Jupiter and Solana RPC (needs the key)
```

On Windows PowerShell, use `$env:LIVE=1; npm test` for the live run.

### Environment variables

All are server-only; [`.env.example`](.env.example) lists them with no values. Never commit `.env.local`.

| Variable | Required | Purpose |
|---|---|---|
| `COINGECKO_PRO_API_KEY` | yes | CoinGecko Pro API key (on-chain endpoints) |
| `JUPITER_API_KEY` | no | Jupiter key; without it the app runs keyless at 0.5 requests per second |
| `JUPITER_RPS` | no | the requests per second your Jupiter plan allows (default 0.5) |
| `SOLANA_RPC_URL` | no | a private RPC; the public endpoint rate-limits holder lookups |
| `TRUSTED_PROXY` | in production | `railway` (trust only `X-Real-IP`), `vercel` (automatic on Vercel) or `none` (default: all clients share one rate-limit bucket) |
| `DATA_DIR` | no | a mounted volume path, so the coin list survives restarts |

### Deployment

The live app runs as one Railway service: `railway.json` sets the build (`npm run build`), start (`npm run start`, which honours `PORT`) and health check (`/api/health`). Production variables: `COINGECKO_PRO_API_KEY`, `TRUSTED_PROXY=railway`, `DATA_DIR=/data` with a volume mounted at `/data`, and `NODE_OPTIONS=--max-old-space-size=384` for a 512 MB instance. Deploy with `railway up` from a folder containing the sources and config (no `node_modules`, no `.env*`). Measured: peak memory 293 MB, idle CPU under 0.01 vCPU. Full record: [`RAILWAY_DEPLOYMENT_REPORT.md`](RAILWAY_DEPLOYMENT_REPORT.md).

---

## Repository guide

```
src/app/              pages (/, /app) and API route handlers (src/app/api/*)
src/lib/              server logic: coingecko, discovery, jupiter, quoteService, poolIdentity,
                      twoLeg, money, costs, solana, lastGood, persist, cache, queue, env
src/lib/api/          handlers, request guards and rate limits, input validation
src/components/       UI: landing/ (hero, live scan, product tour), app/ (scanner, token workspace,
                      execution panel, risk panel, scan status, polling)
tests/                17 test files; fixtures/ are recorded live provider responses
vendor/bigint-buffer  bounds-checked pure-JS replacement for a vulnerable native dependency
artifacts/            production screenshots (railway-production/, release-final/); earlier local evidence folders named in the reports are not published
```

| To check | Read |
|---|---|
| Backend design, provider contracts and acceptance results | [`BACKEND_ACCEPTANCE_REPORT.md`](BACKEND_ACCEPTANCE_REPORT.md) |
| Release audit: hosting, reliability, UX, integration | [`FINAL_RELEASE_READINESS_REPORT.md`](FINAL_RELEASE_READINESS_REPORT.md) |
| Release fixes and their tests | [`RELEASE_FIXES_REPORT.md`](RELEASE_FIXES_REPORT.md) |
| Production deployment, edge behaviour and cost | [`RAILWAY_DEPLOYMENT_REPORT.md`](RAILWAY_DEPLOYMENT_REPORT.md) |
| Frontend design decisions and checks | [`FRONTEND_FINAL_REFINEMENT_REPORT.md`](FRONTEND_FINAL_REFINEMENT_REPORT.md), [`DESIGN_REFERENCE_ANALYSIS.md`](DESIGN_REFERENCE_ANALYSIS.md) |
| Earlier frontend rounds | [`FRONTEND_REDESIGN_PLAN.md`](FRONTEND_REDESIGN_PLAN.md), [`FRONTEND_REDESIGN_REPORT.md`](FRONTEND_REDESIGN_REPORT.md), [`FRONTEND_INSPECTION_REPORT.md`](FRONTEND_INSPECTION_REPORT.md) |
| Demo walkthrough | [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md) |
| Submission status | [`FINAL_SUBMISSION_CHECKLIST.md`](FINAL_SUBMISSION_CHECKLIST.md) |

---

## Security, limitations and attribution

**What PoolSpread will never do.** It never asks for a private key or seed phrase; quoting needs only a public address. It contains no transaction signing, sending or execution code (enforced by a test). It does not custody funds and has no accounts.

**What the risk panel is and is not.** It reports what the mint account allows: authorities, Token-2022 extensions, supply and holder concentration. It is not a security audit of the token, its issuer or its programs, and an active permission is a capability, not evidence of wrongdoing. Holder data may be unavailable when the public RPC rate-limits it; the panel says so.

**Limits of the data and of the quotes.**
- Coverage is limited to what CoinGecko lists for Solana and to DEXes with a Jupiter route label PoolSpread recognises; non-USDC pools are shown but never quoted. It does not cover every Solana token or pool.
- Pool prices are last-trade prices. Only the 8 most active pools of a token are checked for freshness, to conserve API quota; the others show "Not checked".
- Quotes are snapshots valid for about 30 seconds. The two legs would be separate transactions, so price movement, slippage, MEV and failed transactions can change the second leg. Network cost is an estimate (an assumed 400,000 compute units a leg) and excludes tips, MEV and refundable account rent.
- Keyless Jupiter allows 0.5 requests per second shared by all visitors, so quotes queue under load.
- Not investment advice and not a profit forecast.

**Testing limits.** Wallet connection has been tested only with a mock Wallet Standard provider. No physical phone, Firefox or Safari test has been run. The project has had no independent security audit.

**Attribution and third-party material.**
- Market and on-chain data: [CoinGecko API](https://www.coingecko.com/en/api) and [GeckoTerminal](https://www.geckoterminal.com), credited in the interface wherever the data is shown.
- Quotes: [Jupiter](https://jup.ag). Chain data: Solana RPC.
- Token logos are loaded from CoinGecko's image hosts and remain the property of their owners.
- Fonts: Geist, Geist Mono and Instrument Serif (SIL Open Font License), self-hosted through `next/font`.
- `src/styles/wallet-adapter.css` is adapted from `@solana/wallet-adapter-react-ui` (Apache-2.0) with its Google Fonts import removed; `vendor/bigint-buffer` is Apache-2.0.
- npm dependencies keep their own licences.

**Licence.** Not yet chosen. A `LICENSE` file will be added by the repository owner before or with publication.

## Links

- Repository: https://github.com/osodotsol/poolspread
- Live app: https://poolspread-production.up.railway.app
- Demo video (up to 3 minutes): *to be added*
- Track: [Long Tail: Trading & Financial Markets with CoinGecko Data](https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data)
