# Architecture and core engineering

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
| **Railway** | Hosting | One long-lived `next start` service, a 500 MB volume for the coin list, `/api/health` check | [`deployment.md`](deployment.md) |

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
