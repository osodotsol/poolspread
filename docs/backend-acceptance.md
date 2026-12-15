# Backend acceptance record

> Historical engineering record of the backend audit and later fixes, kept for developers and judges. Test counts here are those of each stage; the current baseline is in [testing.md](testing.md).


Audit date: 2026-12-14. Scope: `src/lib/**` (19 modules, ~1,250 lines) and the 5 API routes. Frontend, deployment, git history and transactions were not touched.

## Verdict: **CONDITIONAL PASS**

The financial core (BigInt chaining, strict pool identity, fee accounting, opportunity states) is correct and verified against live data. The audit found **11 confirmed defects, all fixed** and regression-tested, plus 12 residual weaknesses that are documented but not code defects. The pass is conditional on the items in section 7 (deployment topology, a private RPC, and three unverified paths) rather than on any open code defect in the money path.

---

## 1. Verification results (final state, after fixes)

| Check | Result |
|---|---|
| Offline tests (`npx vitest run`) | **103 passed**, 4 skipped (live-only), 10 files |
| Live tests (`LIVE=1`, real CoinGecko + Jupiter + Solana RPC) | **4 / 4 passed** (RWA scan, top scan, GLDx two-leg quote, Token-2022 inspection) |
| TypeScript (`tsc --noEmit`, strict) | clean |
| ESLint (`eslint .`, src + tests) | clean |
| Production build (`next build`) | success; 5 dynamic API routes |
| Client bundle / prerendered output scan for the CoinGecko key value | 44 files, **0 occurrences** |
| Real-server checks of the fixes (`next start`) | all as expected (section 3) |
| Baseline before any change | offline 81/81, live 4/4, tsc/eslint/build clean |

Test-infra note: on the first one or two runs after a file is created or edited, vitest intermittently fails every file with `Vitest failed to find the runner` / `Cannot read properties of undefined (reading 'config')`; the next run passes. Observed ~6 times. **Root cause found in closure (§9.5): it is the drive-letter case of the working directory, not a race.**  ~~It is unresolved;~~ CI should retry once. A separate, real cause of the same message exists: a failing assertion involving BigInt can crash the reporter, so on this error first run the single failing file.

---

## 2. Confirmed working (evidence)

| Area | Evidence |
|---|---|
| **BigInt chaining** | Sell leg input string must equal buy `outAmount` (checked in `toLegQuote`, `evaluateTwoLeg`); live GLDx run: sell `inAmount === buy.outAmount`; values past 2^53 round-trip exactly (`money.test`). No `Number()` on token/USDC amounts. |
| **Fee accounting, no double count** | `quotedPnl = sellOut − input`; `netPnl = quotedPnl − networkCost`; test asserts `quotedPnl − netPnl === networkCost`. Pool fees only appear inside quote outputs. |
| **Pool identity** | `classifyRoute`: pool-exact only for 1 hop, 100%/10000 bps, `ammKey === CoinGecko pool`, mints match direction, no Dynamic Swap. Tested on recorded live routes incl. a real 4-hop split (65.35% share → DEX-restricted). Live: GLDx Orca↔Raydium both legs pool-exact. |
| **Never silently substitutes a pool** | `quoteLeg` returns the best non-exact quote only as `dex-restricted`, which `evaluateTwoLeg` rejects (`wrong_amm`). Probe ladder stops at first exact; stops on 429. |
| **Opportunity states** | `verified_positive` / `not_profitable` / `unverified` with reasons: stale pool, no route, insufficient liquidity, wrong AMM, invalid quote, unsupported DEX/quote asset, rate limited, upstream error. All tested; skipped sell leg adds no spurious reason. |
| **Network cost** | 5,000 lamports × signatures + Jupiter `computeUnitPrice` × assumed 400k CU, ceil-rounded into USDC raw; assumptions returned to the UI. Live estimate ≈ $0.0007. |
| **CoinGecko** | zod-validated schemas against recorded live payloads; rejects malformed data (no default fabrication); base-side filter (pools where the token is the *quote* are excluded; found via real data); outlier / inactive / low-liquidity / non-USDC / not-quotable flags; RWA discovery (647 Solana RWA tokens) live. |
| **Jupiter** | `/swap/v2/build` with `dexes`, `dynamicSwap=false`, exact raw amount, key only in `x-api-key` header; serialized queue (≥2.3 s keyless gap); error mapping for recorded bodies (`No routes found`, `Insufficient liquidity`, 429, 5xx). |
| **Solana inspection** | Recorded mainnet mints: legacy SPL (USDC with authorities, TRUMP revoked) and Token-2022 xStock (PermanentDelegate, Pausable, TransferHook unset, ScaledUiAmount, ConfidentialTransfer). Neutral wording (no "malicious/scam/rug"); extensions that are present-but-unset are reported as inactive; concentration math exact. |
| **API security basics** | Same-origin check on POST, strict zod validation (`.strict()`, size regex, $10–$100k), body ≤2 KB, JSON content-type required, sanitized errors (never echo upstream URL/headers/keys; sentinel-key test), keys only read in `src/lib/env.ts` (source scan test), no `NEXT_PUBLIC_*`, no signing/execute/Blink/Memo code (scan test). |
| **Backend ↔ frontend contract** | New `contract.test.ts` (7 tests) runs the real handlers and asserts every field path read by the components exists, BigInt fields arrive as strings, failed-leg shape (`ok:false, kind, message`, `skipped`), and the client size regex equals the server rule. `tsc` also checks the client wire types against server types. |

---

## 3. Defects found, fixed, and regression-tested

Each was reproduced first with a probe asserting correct behaviour (`tests/audit.test.ts`, 15 tests, all failing before the fix, all passing after). Real-server confirmation is noted where done.

| # | Severity | Defect (confirmed before fix) | Fix | File |
|---|---|---|---|---|
| D1 | **High** | Jupiter network error/timeout **threw out of `quoteLeg`** → `/api/quote` returned **500** and lost the whole evaluation. | `rawBuild` catches fetch/JSON failures → `upstream_error` leg → result is `unverified` (HTTP 200). | `jupiter.ts` |
| D2 | **High** | A `rate_limited`/failed Jupiter result was **cached for 8 s** and replayed. | Failures are never cached (`NotCacheable`); in-flight dedupe retained. | `jupiter.ts` |
| D3 | Medium | CoinGecko network error/timeout → 500 `internal_error`. | `cgGet` maps to `UpstreamError(504)` → 502 `upstream_error` (underlying error never surfaced). | `coingecko.ts` |
| D4 | Medium | Unknown mint: CoinGecko returns 404 (verified live), API reported **502 upstream_error**. | 404 → `404 {"error":"token_not_found"}`. Verified on real server. | `http.ts` |
| D5 | Medium | Base58-valid but non-32-byte input (e.g. 44×`1`) passed validation → **500** on `/risk`, 502 on `/token`. | Validation now requires decoding to 32 bytes. Real server: 400 `invalid_mint`. | `validate.ts` |
| D6 | Medium | An SPL **token account** (not a mint) passed to `/risk` → spl-token throws an error with an **empty message** → 500. | `parseMint` wraps unpack failure → 422 `not_a_token_mint`. Verified with a real Token-2022 token account on the real server. | `solana.ts` |
| D7 | **High (financial)** | SOL price of 0 (or negative) produced a **zero network cost**, so a thin result could be labelled verified positive. | `estimateNetworkCost` throws on non-positive price; `solUsd` schema requires `positive().finite()`; caught → network cost null → `unverified`. | `costs.ts`, `coingecko.ts`, `quoteService.ts` |
| D8 | Medium (integrity) | A single-hop route whose hop amounts disagreed with the quote totals was still classified **pool-exact**. | Pool-exact now also requires hop `inAmount`/`outAmount` to equal the quote totals, else `invalid_quote`. Real Jupiter responses pass (live test). | `jupiter.ts` |
| D9 | Medium | `quotedAt` was set at *response* time, so a cached (up to 8 s old) leg **refreshed the expiry clock**. | `quotedAt` = oldest leg quote time. | `quoteService.ts` |
| D10 | **High (security/abuse)** | GET endpoints (CoinGecko / RPC fan-out) were **unthrottled**; per-client POST limit keyed on `x-forwarded-for` is **spoofable**; no queue-depth cap so bursts piled up past `maxDuration`. | GET limit 120/min/client; **global** quote cap 40/min (backstop against header spoofing); `503 busy` when ≥12 jobs wait on the Jupiter queue (`jupiterBacklog`). | `handlers.ts`, `queue.ts`, `jupiter.ts` |
| D11 | Low | TTL cache and rate-limit tables grew **without bound** (arbitrary mints/IPs). | Cache prunes expired then oldest at 1,000 entries; limiter table prunes expired windows at 2,000. | `cache.ts`, `http.ts` |

Not fixed because they are not defects of this code (see §4–§5): per-instance state, spoofable per-client key when not behind a trusted proxy, the open items in §6.

---

## 4. Remaining weaknesses (documented, not changed)

1. **Per-process state.** Caches, rate limits and the *Jupiter serialization queue* live in memory. On serverless / multi-instance hosting each instance has its own queue, so the effective Jupiter rate is `instances × plan RPS` and 429s become likely. Needs a shared limiter (e.g. Redis) or a single long-lived instance. Highest-impact deployment caveat.
2. **No authentication by design.** Origin check only stops *browsers* on other sites; `curl` can set any Origin. Abuse protection is rate limiting only; the per-client key is `x-forwarded-for` (trustworthy only behind a proxy that overwrites it). The global cap is the backstop.
3. **`maxDuration = 60`** on quote/compare. Keyless Jupiter: one leg can take up to 3 probe calls × ~2.3 s; `compare` of 3 pools can approach or exceed 60 s. Mitigated, not eliminated, by the backlog cap; a Jupiter key + `JUPITER_RPS` is recommended.
4. **`scan` hides partial failures.** Per-token CoinGecko failures are swallowed (`catch → []`); the response does not say how many tokens failed. `rwaTokens` is all-or-nothing if one category page fails.
5. **Only the first 20 pools per token** (CoinGecko page 1, sorted by 24 h volume) are considered; a lesser pool cannot be selected.
6. **Outlier flag with exactly 2 pools** compares each to the mean, so a large mispricing flags *both*; both are then excluded from the displayed spread (conservative, but not "which one is wrong").
7. **Staleness semantics:** if CoinGecko's trades call fails, the pool is treated as stale ("no recent trade") rather than "freshness unknown".
8. **Token-2022 transfer fee** uses `newerTransferFee` unconditionally; it ignores the epoch at which a scheduled fee becomes active. No recorded mint with a transfer fee exists to test it.
9. **Worst-case figure** uses the sell leg's slippage floor with the buy filling at quote; the buy leg's own floor is not chained (disclosed in code, not in the UI text).
10. **No `Retry-After`** header on our own 429/503 responses.
11. **Slippage fixed at 50 bps**; not user-selectable.
12. **Dependencies:** `npm audit --omit=dev` reports 17 (3 high) via `@solana/spl-token → @solana/buffer-layout-utils → bigint-buffer` (buffer overflow in `toBigIntLE`). The suggested "fix" is a downgrade to spl-token 0.1.8, which is not a real remedy. Exposure here is limited to parsing fixed-layout RPC account data; track upstream. `bigint-buffer` also falls back to pure JS at runtime (warning only).

---

## 5. Security review summary

- Credentials: only `src/lib/env.ts` reads `process.env`; verified by test and by bundle scan (0 key occurrences). `.env.local` is git-ignored; `.env.example` is blank.
- Errors: fixed public error codes; upstream bodies/URLs/keys never returned (sentinel test + D3 fix).
- Input: all mint/pool/taker fields validated to 32-byte pubkeys (D5); sizes bounded; unknown fields rejected; pools resolved server-side from CoinGecko, so a client cannot inject a DEX label or pool.
- SSRF/injection: user input is only placed in path segments after strict validation, or in query strings via `URLSearchParams`.
- No signing, no `/execute`, no `/order`, no private keys, no cookies (so no CSRF surface).
- Open: items 1–3 and 12 of §4.

---

## 6. Unverified functionality (could not be exercised in Stage 1)

| Item | Why unverified | What exists instead |
|---|---|---|
| Holder concentration on **real** data | Public Solana RPC returns 429 for `getTokenLargestAccounts`; no private RPC configured | Arithmetic tested on synthetic inputs; graceful degradation tested with the recorded 429 and live (UI shows "set `SOLANA_RPC_URL`") |
| Jupiter with an **API key** / higher RPS | No `JUPITER_API_KEY` available | Header placement unit-tested only |
| Jupiter and CoinGecko **429 retry/backoff** against the live services | Cannot be induced safely | Unit tests with stubbed 429 |
| Quotes for ZeroFi / HumidiFi pools | `/build` returns "No routes found"; cause unknown | Those DEXes are marked not quotable |
| Wallet-connected flow in a browser | Frontend out of scope; needs a wallet extension | API path verified live; contract test passes |
| Atomic two-leg execution, compute units, MEV | Out of MVP scope, nothing is simulated | CU is a stated assumption |
| Multi-instance behaviour | Single local process only | See §4.1 |

---

## 7. Conditions attached to the PASS

1. Deploy as a **single long-lived instance**, or add a shared rate limiter, before exposing publicly (§4.1).
2. Set a **private `SOLANA_RPC_URL`** and verify holder data live, and set `JUPITER_API_KEY` + `JUPITER_RPS` for production use.
3. Put the app behind a proxy that **overwrites `x-forwarded-for`**, or accept that only the global cap is reliable.
4. Treat the vitest startup flake as a CI retry condition and review `npm audit` item 12.

---

## 8. Changes made during this audit (backend only)

Modified: `src/lib/jupiter.ts`, `queue.ts`, `coingecko.ts`, `costs.ts`, `solana.ts`, `quoteService.ts`, `cache.ts`, `src/lib/api/http.ts`, `validate.ts`, `handlers.ts`.
Added: `tests/audit.test.ts` (15 regression tests for D1–D11), `tests/contract.test.ts` (7 contract tests), this report.
Not touched: all of `src/components/**`, `src/app/page.tsx`, `layout.tsx`, `globals.css`, routes' public shapes (no contract change). Nothing was committed, deployed or broadcast. Servers started for checks (ports 3113) were stopped.

*(Superseded by the Stage 1 closure verdict in §9.)*

---

## 9. Stage 1 closure (2026-12-14)

Scope: the three release-critical concerns from the CONDITIONAL PASS plus a ranking of the 12 residual weaknesses. No redesign, no frontend change, nothing committed or deployed, no paid service, no credential read or printed.

### 9.1 Deployment rate limiting (§4.1) — analysed; no code change; host decision required

**How the code behaves.** `RateLimitedQueue` in `queue.ts` is one `Promise` chain plus a `lastStart` timestamp inside a module-level `const queue` in `jupiter.ts`. It serializes and spaces Jupiter calls **per JavaScript process**, and nothing else. The same is true of the TTL cache, the per-client limiter and the global cap of 40 quotes/min.

**On Vercel multi-instance hosting.** Each function instance loads its own copy of the module, so each has its own queue, its own `lastStart` and its own counters. Vercel can run several instances at once for concurrent traffic, and an instance can be recycled at any time, which resets all of its state. Instances cannot be pinned to one. So:

- **Yes, the account-wide Jupiter limit can be exceeded.** With N warm instances the effective rate is up to `N × JUPITER_RPS` (keyless: N × 0.5 RPS), and the global cap becomes `N × 40/min`. The `503 busy` backlog guard is also per instance.
- Whether the keyless limit is per account, per key or per egress IP is not documented in a way I could verify offline. A shared key is certainly one account-wide budget; keyless on Vercel may be per egress IP. **Do not rely on the keyless case behaving better.**

**What the failure looks like (checked in code and tests).** It is an availability problem, not a correctness problem. A 429 becomes a `rate_limited` leg, is never cached (D2), the result is `unverified`, and a profit is never shown. No money path is affected.

**Options at $0, in order of recommendation.**

| # | Option | Cost | Guarantee | Notes |
|---|---|---|---|---|
| A | **Run `next start` as one long-lived process** on a free single-instance host (an always-free VM, or a free web-service tier that cannot scale out) | $0 | **Exact**: one process = one queue | Free tiers that sleep when idle lose in-memory state on wake. That is harmless, since all state is cache and counters. Verify the chosen host's current free terms and that it cannot auto-scale before relying on it. |
| B | Stay on Vercel and add a **shared slot gate** in a free-tier Redis (REST, plain `fetch`, no new package): before each Jupiter call, `SET jup:slot <id> NX PX <gap>`; if it fails, wait the remaining TTL and retry; fail closed to `rate_limited` when Redis is unreachable | $0 (free tier) | Exact while Redis is up | About 60 lines in `queue.ts`, testable with a stubbed fetch. Needs a free account and two secrets. Counts against the free command quota, which sustained 0.5 RPS can exhaust (about 86k commands/day), so it fails closed under heavy load. **Not implemented here** because it cannot be verified against the real service without credentials, and the scope was "do not redesign". |
| C | Stay on Vercel with no shared state | $0 | **None** | Acceptable only as a low-traffic demo: set `JUPITER_RPS` conservatively, accept `unverified` results under bursts, and keep the global cap. |

**Recommendation:** A for the MVP. B is the upgrade path if Vercel is mandatory. C is a demo only.

### 9.2 bigint-buffer (§4.12) — fixed

**Dependency path (exactly one):** `@solana/spl-token@0.4.15 → @solana/buffer-layout-utils@0.3.0 → bigint-buffer@1.1.5`. Used only in `src/lib/solana.ts` through spl-token's mint and account decoding.

**Advisory.** GHSA-3gc7-fjrx-p6mg, "Buffer Overflow via `toBigIntLE()`", CVSS 7.5. Affected `<= 1.1.5`; **no patched version exists** (1.1.5 is the last release, `first_patched_version: null`). The overflow is in the native C++ addon.

**Reachability in this app (analysis).**
1. The native addon is **not present** here: `bindings` fails to load (`build/` is empty) and the package falls back to its pure-JS path, so the native overflow code does not run on this machine. A host with a compiler toolchain could build it during `npm install`; that cannot be ruled out for a deployment.
2. `buffer-layout-utils` calls `toBigIntLE` only on `blob(8)`-style fixed-width slices of an account the RPC returned, so the length is fixed by the layout, not by the attacker. A hostile RPC could influence the bytes, not the length.
3. Net: practically unreachable, but the advisory had no remedy on offer other than `npm audit fix --force`, which would **downgrade spl-token to 0.1.8** (a breaking, older API). I did not do that.

**Fix applied (no downgrade, no API change).** `vendor/bigint-buffer/` is a 4-function, pure-JS, bounds-checked drop-in with the same exports (`toBigIntLE/BE`, `toBufferLE/BE`) and no native addon. It is wired in with a root dependency `"bigint-buffer": "file:./vendor/bigint-buffer"` plus `"overrides": {"bigint-buffer": "$bigint-buffer"}`. Behaviour was checked against the upstream pure-JS build with 20,000 random inputs (decode and encode, both endiannesses): identical. It also rejects non-byte inputs and negative numbers, and never writes past the requested width. Where the upstream fallback silently kept the wrong bytes for an oversize number, the shim keeps the low bytes, as the native version did.

**Result.** `npm audit --omit=dev`: **3 high → 0 high**. The `bigint-buffer` and `buffer-layout-utils` entries are gone. 16 moderate remain (below). A regression test confirms the installed tree resolves to the shim.

**Remaining moderates (not fixed):** all enter through `@solana/web3.js@1.x → jayson → stream-json / uuid`. `stream-json` DoS and prototype-pollution issues need attacker-controlled JSON on the streaming paths; `uuid` needs a caller-supplied output buffer. This app talks to one configured RPC and never feeds them user input. There is no non-breaking fix (it would need the web3.js 2.x rewrite). Documented, not reachable in practice.

### 9.3 Client identification (§4.2) — fixed

**Before.** `clientKey()` took the first value of `x-forwarded-for` unconditionally. Any caller can send that header, so each request could present a fresh "client" and avoid the per-client limits (the global cap was the only backstop).

**Now (`src/lib/api/http.ts`, `src/lib/env.ts`).**
- Forwarding headers are believed **only** when the deployment is trusted: `TRUSTED_PROXY=vercel`, or automatically when `VERCEL=1` (`TRUSTED_PROXY=none` opts out). Everywhere else every request maps to one `"direct"` bucket, which cannot be spoofed; the per-client limit then acts as a second global limit.
- On Vercel, headers are read in the order `x-vercel-forwarded-for`, `x-real-ip`, `x-forwarded-for`, taking the first entry that passes `net.isIP`. Garbage or oversized values never become bucket keys. If none is valid the request falls into a shared `"unknown"` bucket instead of a per-client one.
- The Vercel behaviour (the edge sets these headers and does not pass through client-supplied values) is taken from Vercel's documentation as I know it. **I could not verify it live in this session.** After the first deploy, confirm by sending a request with a fake `x-forwarded-for` and checking that the app keys on the real IP.
- Tests: 4 new tests in `tests/closure.test.ts` (spoofing yields one bucket; Vercel header preference and first-IP parsing; invalid values rejected; env selection).

**Residual limitations (documented):**
- No authentication: `curl` can set any Origin, so abuse protection is rate limiting only.
- Behind NAT or a mobile carrier, many users share one IP and one bucket; one heavy user can lock out others on that network.
- IPv6 users are keyed by full address, so a /64 holder can rotate addresses. The global cap still bounds the total.
- Counters are per instance (§9.1), so the "per client" limits multiply by the instance count on Vercel.
- A self-hosted deployment behind your own reverse proxy gets the shared bucket unless `TRUSTED_PROXY` is extended. Only `vercel` is implemented; a new mode should be added deliberately, not by trusting the header by default.

### 9.4 The 12 residual weaknesses, ranked

Scores are the harm if the weakness bites, 3 = high, 1 = low: **S**ecurity, **C**orrectness, **R**eliability, **U**ser impact.

| Rank | # | Weakness | S | C | R | U | Decision |
|---|---|---|---|---|---|---|---|
| 1 | 1 | Per-process state / queue on multi-instance hosting | 1 | 1 | 3 | 3 | **Must resolve before public launch** — choose host (§9.1); not a frontend blocker |
| 2 | 7 | CoinGecko trades failure is shown as "stale pool" | 1 | 3 | 2 | 3 | **Fix before frontend integration** — the UI would present an outage as a market fact; needs a third state (`freshness: unknown`), which changes the response shape |
| 3 | 4 | `scan` hides partial failures; `rwaTokens` all-or-nothing | 1 | 3 | 2 | 3 | **Fix before frontend integration** — add `failed`/`partial` counts to the response so the UI can say "results incomplete"; also a shape change |
| 4 | 3 | `maxDuration=60` vs keyless probe ladder (compare of 3 pools can exceed it) | 1 | 1 | 3 | 2 | Mitigate before launch: set a Jupiter key + `JUPITER_RPS`, or cap `compare` to 2 pools; no shape change |
| 5 | 2 | No authentication | 3 | 1 | 2 | 1 | Document. Rate limiting plus §9.3 is the design; revisit if abused |
| 6 | 10 | No `Retry-After` on our own 429/503 | 1 | 1 | 2 | 2 | Cheap; add with the frontend's backoff (one header, no body change). Safe to defer |
| 7 | 8 | Token-2022 transfer fee ignores the activation epoch | 1 | 2 | 1 | 2 | Document. Informational risk panel only; no recorded fee-bearing mint to test against, so a change would be unverified |
| 8 | 9 | Worst-case figure does not chain the buy leg's slippage floor | 1 | 2 | 1 | 2 | Document, and state it in the UI text (the frontend is where that wording goes) |
| 9 | 6 | Two-pool outlier flag marks both pools | 1 | 2 | 1 | 1 | Document. Conservative direction (excludes more, never less) |
| 10 | 5 | Only the first 20 pools per token | 1 | 2 | 1 | 1 | Document. Pools are ordered by 24 h volume, so the omitted ones are the least liquid |
| 11 | 11 | Slippage fixed at 50 bps | 1 | 1 | 1 | 1 | Document. Feature, not a defect |
| 12 | 12 | `bigint-buffer` advisory | — | — | — | — | **Closed** (§9.2) |

**Must be fixed before frontend integration: #7 and #4.** Both change the JSON the frontend reads, and the frontend should be built against the final shape rather than patched afterwards. Neither is a money-path defect (they under-report certainty, never invent profit), so they do not block the backend verdict.
**Must be resolved before public deployment (no frontend dependency): #1, and #3's mitigation.**
**Safe to leave documented: #2, #5, #6, #8, #9, #10, #11.**

### 9.5 Verification after the changes

Run from **PowerShell at the repository root** (see the note below).

| Check | Result |
|---|---|
| `npx vitest run` | **110 passed**, 4 skipped (live-only), 11 files (103 before + 7 new in `tests/closure.test.ts`) |
| `npx tsc --noEmit` | clean |
| `npx eslint .` | clean |
| `npx next build` | success, 5 dynamic API routes, no output change |
| `npm audit --omit=dev` | high 3 → **0**; 16 moderate (web3.js → jayson, §9.2) |
| Live tests (`LIVE=1`) | **not re-run** after the changes. The changes touch only the client-key function and the bigint decoding path, which `solana.test.ts` already covers with recorded mainnet mints (passing). Re-run before release. |

**Two further findings made during closure:**

1. **The "vitest flake" is not a race.** When the shell's working directory has a lowercase drive letter (`c:\projects\...`, which Git Bash gives you), vitest loads itself twice under two path spellings and every file fails with `Vitest failed to find the runner` / `reading 'config'`. It failed 100% of runs from Git Bash and passed from PowerShell with `C:\`. This explains the "intermittent" behaviour reported in §1. **Run tests from a shell whose cwd starts with an uppercase `C:`.** CI on Linux is not affected. I did not change the vitest config.
2. **A fresh `npm install` was failing before this work.** vitest 5.1.2 requires `@types/node` `^22 || >=24`, while `package.json` pinned `^20`, so `npm install` (and therefore a Vercel build) stopped with `ERESOLVE`. The existing `node_modules` had been installed with relaxed peer handling. Fixed by moving the dev-only `@types/node` to `^22` (types only, no runtime effect; typecheck and build pass). This also made npm install the optional peers of the wallet packages (for example `react-native`) into `node_modules`; they are not imported by the app and do not appear in the build output. Treat the larger `package-lock.json` diff as expected.

### 9.6 Files changed in closure

Modified: `src/lib/env.ts` (`trustedProxy`), `src/lib/api/http.ts` (`clientKey`), `.env.example` (`TRUSTED_PROXY`), `package.json` and `package-lock.json` (override, `@types/node`).
Added: `vendor/bigint-buffer/` (3 files), `tests/closure.test.ts`.
Not touched: all frontend files, route shapes, `jupiter.ts`, `queue.ts`. The existing audit tests D2 and C3 still pass unchanged; they now run against the shared `"direct"` bucket in the test environment.
Nothing was committed or deployed. No credentials were read or printed, and no paid service was introduced.

### 9.7 Closure verdict

| Concern | Status |
|---|---|
| bigint-buffer | **Closed** (high advisories removed, no downgrade, tested) |
| Client identification | **Closed in code**; live Vercel header behaviour to be confirmed on first deploy; limitations documented |
| Deployment rate limiting | **Open by design**: needs the host decision (§9.1); code is correct for a single process; failure mode is `unverified`, never a false profit |
| Residual weaknesses | #7 and #4 recommended before frontend integration; others documented |

**Closure verdict (superseded by §10): CONDITIONAL PASS.**

The backend is sound enough to start frontend integration once #7 and #4 are done. Conditions that remain, all outside the money path:
1. Deploy as a single long-lived process (§9.1 option A), or implement the shared gate (option B), before exposing it publicly.
2. Set a private `SOLANA_RPC_URL`, `JUPITER_API_KEY` and `JUPITER_RPS`, and re-run the live tests, including holder concentration (§6).
3. Confirm the real-IP header behaviour on the first deployment.

---

## 10. Final corrections: #7 pool freshness and #4 scan partial failures (2026-12-14)

Scope: only the two pre-integration defects. No frontend component was modified. Nothing committed or deployed; no credentials read or printed.

### 10.1 Defects reproduced (before any source change)

`tests/final.test.ts` was written first and run against the unchanged code: **27 of 27 failed**. What the old code actually did:

| Defect | Observed behaviour before the fix |
|---|---|
| **#7** trades request fails (HTTP 500/429, timeout, non-JSON, wrong shape) | `/api/token/[mint]` returned `stale: true` for the pool; `/api/quote` added the reason `stale_pool` ("Pool has no recent trade"). A failed request was reported as market inactivity. |
| **#7** a trade with an unreadable timestamp | Silently skipped. If every timestamp was unreadable the result was `null`, which was then read as "no trades". Skipping only some could also hide the newest trade. |
| **#4** every per-token pool lookup fails (outage, rate limit, missing key) | `/api/scan` returned **HTTP 200** with `groups: []`, which the UI shows as "No multi-pool tokens in this scan". |
| **#4** one token fails | The token vanished from the result with no trace (`catch → []`). |
| **#4** metadata request fails | Silently ignored; no symbols, no indication. |
| **#4** one RWA category page fails | The whole RWA list failed (all-or-nothing). |
| **#4** discovery page 2 fails / pool rows with missing relationships | Page-2 failure failed the whole scan. Unusable pool rows were dropped without a count. |

### 10.2 Fixes implemented

**#7 — freshness is now evaluated, not assumed.**
- `poolFreshness()` (`coingecko.ts`) returns `known` (request succeeded and parsed; `lastTradeMs` may be `null` if the response held no trades) or `unknown` with a fixed reason: `rate_limited`, `timeout`, `upstream_error`, `invalid_response`. It never throws and a failure is never cached.
- `classifyFreshness()` (`discovery.ts`) is the only place that decides: `fresh` / `stale` / `unknown`. Stale requires a successful evaluation.
- Trade timestamps are strict: one unreadable timestamp makes the whole response `invalid_response` instead of being skipped.
- `/api/quote`: new reason `freshness_unknown` (result is `unverified`, never verified-positive). `stale_pool` is now used only for a genuine stale evaluation. The two never appear together for the same pool.
- Pools past the first 8 that `/api/token` does not check are now explicitly `unknown` / `not_checked` (they already had `stale: null`).
- Unknown never fabricates a value: `lastTradeMs` is `null`, `stale` is `null`.

**#4 — a scan reports exactly what failed.**
- `scan()` no longer swallows errors. It returns `status` (`complete` | `partial` | `failed`) and `issues[]`, keeps every successful result, and never throws on upstream errors.
- Paths covered: top-mode discovery pages 1 and 2 (independent); RWA coin list; each RWA category page (one failure keeps the other categories; **a partial RWA list is not cached for the hour**, so it recovers on the next scan); each token's pool lookup (names the mint); pool rows CoinGecko returned without token/dex relationships (counted as `incomplete_pool_data`); token metadata.
- `failed` = discovery unusable, or every token lookup failed. It uses the same HTTP codes as before (`502 upstream_error`, `503 service_not_configured`, `503 upstream_rate_limited` with `retry-after`), so existing error handling in the frontend still triggers.
- Issues carry fixed codes only; no upstream URL, body, key or error text.

### 10.3 Response contract changes (additive; no existing field removed or renamed)

**`GET /api/scan`** — existing fields `groups`, `symbols`, `scannedTokens`, `mode`, `fetchedAt`, `attribution` unchanged. New:

| Field | Meaning |
|---|---|
| `status` | `"complete"` \| `"partial"` \| `"failed"` |
| `issues` | `[{ stage: "discovery"\|"rwa_list"\|"pools"\|"metadata", code: "rate_limited"\|"timeout"\|"upstream_error"\|"invalid_response"\|"incomplete_pool_data"\|"not_configured", mint?, count? }]` |
| `succeededTokens`, `failedTokens` | `scannedTokens` = `succeededTokens` + `failedTokens` |

HTTP 200 for `complete` and `partial`. `failed` is 502/503 with `error` as before **and** the same structured body (`status: "failed"`, `issues`). The current frontend only reads `error` on non-2xx, so it keeps working; it ignores `status`/`issues` until it is updated, which means **a `partial` scan is not yet announced in the UI**.

**`GET /api/token/[mint]`** — each pool row keeps `lastTradeMs` and `stale`. New per pool: `freshness` (`"fresh"|"stale"|"unknown"`), `freshnessReason` (`null`, `"no_trades_in_window"`, `"not_checked"`, or an upstream code). **Semantic change:** `stale` is now `null` when freshness is unknown (it was `true` on failure). The existing component already renders `null` as "n/a".

**`POST /api/quote`, `/api/compare`** — `freshness` keeps `buyLastTradeMs`, `sellLastTradeMs`, `staleAfterMs`. New: `buyStatus`, `sellStatus`, `buyReason`, `sellReason`. New unverified reason `freshness_unknown`. The frontend's reason table (`REASON_TEXT` in `src/lib/format.ts`, a shared helper, not a component) has a text for it; an unmapped reason would otherwise show without text.

Types in `src/lib/clientTypes.ts` were updated to match.

### 10.4 Regression results

`tests/final.test.ts`: 27 tests, all passing after the fix.

| Scenario | Covered |
|---|---|
| Fresh, stale (old trade), stale (no trades) | token + quote |
| Unknown: HTTP 500, HTTP 429, network timeout, non-JSON, wrong JSON shape, unreadable timestamps | each asserts `stale: null`, `lastTradeMs: null`, correct reason, pools still returned |
| Quote with outage vs stale vs healthy | `freshness_unknown` vs `stale_pool` vs unchanged `not_profitable` |
| Unknown freshness cannot yield `verified_positive` | unit test on `evaluateTwoLeg` |
| A failed trades request is not cached as "no trades" | recovers next request |
| Scan complete / partial (token, metadata, discovery page, dropped pool rows, one RWA category) / failed (all tokens, all rate limited, discovery down, key missing, RWA list down, every RWA category) | status, HTTP code, issues, preserved groups |
| No fabricated values | failed token absent from `groups`, `symbols` empty on metadata failure, no timestamps invented |
| Error bodies | no key, URL or upstream text |

### 10.5 Clean-install results (Windows PowerShell, the repository root, Node 24.23.0, npm 11.21.3)

`node_modules` was deleted first, then:

| Step | Result |
|---|---|
| `npm ci --legacy-peer-deps` | **success**, exit 0, 657 packages, ~4 min; `bigint-buffer` resolves to `1.1.5-poolspread.1` (vendored) |
| `npx vitest run` | **137 passed**, 4 skipped (live-only), 12 files passed, 1 skipped (110 before + 27 new) |
| `npx tsc --noEmit` | exit 0 |
| `npx eslint .` | exit 0 |
| `npx next build` | exit 0; same 5 dynamic API routes |
| `npm audit --omit=dev` | 0 high, 16 moderate (unchanged, §9.2) |

Not verified: plain `npm ci` **without** `--legacy-peer-deps` was not run in this pass (§9.5 changed `@types/node` to fix the earlier `ERESOLVE`; it was verified with `npm install` then, not `npm ci`). **Live tests were not re-run**, so no live-service claim is made for these changes. The behaviour above is shown against stubbed CoinGecko/Jupiter responses and recorded fixtures only.

### 10.6 Files changed

Modified: `src/lib/coingecko.ts`, `discovery.ts`, `quoteService.ts`, `twoLeg.ts`, `types.ts`, `format.ts` (one reason text), `cache.ts` (`invalidate`), `clientTypes.ts`, `src/lib/api/handlers.ts`. Added: `tests/final.test.ts`. No component, page, layout, or route file touched; `rwaTokens`, `tokenPools` and `topPools` keep their signatures.

### 10.7 Remaining blockers

No open code defect in the backend. Outstanding, all outside the money path:

1. **Frontend must consume the new fields** before the UI is truthful: show a banner for `status: "partial"`; show "unknown" (not "stale") for `freshness: "unknown"`. Until then a partial scan looks complete. This is the frontend integration work, not a backend defect.
2. **Deployment topology** (§9.1): single long-lived process, or the shared limiter, before public exposure.
3. **Private `SOLANA_RPC_URL`, Jupiter key/RPS, and live re-run** (§6, §9.7): holder concentration and live behaviour remain unverified.
4. **Confirm real-IP header behaviour** on the first Vercel deployment (§9.3).
5. Unchanged documented weaknesses: #2, #3, #5, #6, #8, #9, #10, #11 (§9.4).

### 10.8 Final backend acceptance recommendation

**PASS for frontend integration.** Both pre-integration defects are fixed and regression-tested, the clean install and all offline gates pass, and the contract changes are additive.

**CONDITIONAL PASS for public release**, until items 2–4 above are done. They are deployment and configuration conditions, not code defects.

---

## 11. CoinGecko coin-list reliability fix (2026-12-15, approved by the maintainer)

### 11.1 Defect (reproduced live before the change)
- `/api/scan?mode=rwa` returned **HTTP 502 `upstream_error`**, stage `rwa_list`, after about 15.1 s, three times in a row.
- **Cause:** CoinGecko's `/coins/list?include_platform=true` (~20.8k coins) often took longer than `cgGet`'s 15 s timeout on this connection.
- **No fallback copy:** the list lived inside the hour-long `cg:rwa` cache, so one failed download meant no tokenized-asset scan at all.
- **Misclassification:** a timeout while *reading the body* escaped `cgGet`'s try/catch, so it was reported as `upstream_error` ("provider error") rather than `timeout`.

### 11.2 Changes
1. **45 s timeout for the coin list only:** `COIN_LIST_TIMEOUT_MS`. Every other CoinGecko request keeps 15 s.
2. **24 h last-good store** for the coin list, in the new `src/lib/lastGood.ts`.
   - Only the Solana id → mint map is kept (one value), so memory is bounded.
   - **Single-flight:** concurrent scans share one download.
   - **Failed refresh:** the previous copy is served as `stale`, with the reason and its real `fetchedAt`. The provider is not asked again for 5 min (`COIN_LIST_RETRY_AFTER_FAILURE_MS`).
   - **Failed first download (no copy):** the scan fails as before (HTTP 502/503, issue `rwa_list`).
   - **Empty or unparseable list:** treated as a failure (`invalid_response`). It never replaces a good copy and never counts as an empty success.
3. **Classification in `cgGet`:** an abort while reading the body is `timeout` (504); a non-JSON body is `invalid_response`; HTTP errors stay `upstream_error`. Connection-level failures stay `timeout`, as the accepted contract tests require.
4. **Per-token metadata, split by volatility:**
   - **Identity** (name, symbol, decimals, CoinGecko id, logo): a bounded LRU of 2,000 mints with a 6 h TTL, requesting only missing mints. Used by the scan (`tokenIdentities`).
   - **Token price:** `tokenMetaLive`, cached 30 s like pool data, with a new `priceFetchedAt`.
   - This was a latent issue: the workspace's "CoinGecko token price" used to come from a **10 min** metadata cache while the page said "pools loaded 0s ago".
5. **Freshness exposed:**
   - **Scan response:** in rwa mode it carries `metadata.coinList = { source: "fresh" | "cached" | "stale", fetchedAt, refreshError? }`. A hit on the hour-long category cache is reported as `cached`, never `fresh`.
   - **App scanner:** when the source is `stale`, it shows "Tokenized-asset list is from an older copy", with the age and the reason, and states that prices, pools and liquidity are live.
   - **Landing preview:** adds "· older token list".
   - **Token workspace:** shows the price's own age.
6. **Time budget:**
   - `/api/scan` now declares `maxDuration = 120`: a 45 s coin-list download plus 15 s category, pool and metadata requests.
   - The landing preview's client timeout went from 90 s to 130 s, so it outlives the server.
   - **Host note:** the platform must allow 120 s (for example, Vercel with fluid compute). A 60 s cap would cut a cold tokenized-asset scan short; the Most Traded fallback still applies.

**Not changed:**
- Pool, trade, liquidity and SOL-price TTLs (30 s / 15 s / 30 s).
- Jupiter quoting, quote expiry, financial calculations, freshness classification.
- The Most Traded fallback and partial-scan reporting.

A stale coin list does not change scan `status` and does not mark any pool stale.

### 11.3 Tests (`tests/metadataCache.test.ts`, 16 new)
**Store (unit):**
- A first download is fresh.
- A read within the TTL is a cache hit (one load).
- An expired copy is refreshed.
- A failed refresh serves the last good copy as stale with the reason, then backs off, then recovers.
- A failed first download throws and caches nothing.
- Concurrent readers share one load.
- The LRU evicts the least recently used entry and expires by TTL.

**Real scan path:**
- Exactly one 45 s timeout (the coin list); everything else uses 15 s.
- Fresh → cached within 24 h, with no second download.
- Re-downloaded after 24 h.
- A failed refresh serves the stale list while pools are still re-fetched; the back-off holds.
- A failed first download fails the scan with the right code: fetch timeout → `timeout`, **body-read timeout → `timeout`**, HTTP 500 → `upstream_error`, bad JSON → `invalid_response`, empty list → `invalid_response`.
- An empty list never replaces a good copy.
- Concurrent scans make one download.

**Market data:**
- The token price carries `priceFetchedAt` and is re-fetched after 30 s.
- The identity cache holds no prices.
- Pools are re-fetched after 30 s.
- A stale coin list leaves scan status unchanged.

### 11.4 Results (PowerShell, the repository root; no dependency change, so no `npm ci`)

| Check | Result |
|---|---|
| Vitest (offline) | 160 passed, 4 skipped (live-only) |
| `tsc --noEmit` | clean |
| ESLint | clean |
| `next build` | succeeds; all routes built (`/api/scan` with `maxDuration = 120`) |

**Live tests** (`LIVE=1`):
- **First run:** 3 of 4 failed. Each hit the test file's own **20 s per-test limit**, including the Solana RPC test, which this change does not touch.
- **Re-run with `--testTimeout=180000`** (test file unchanged): **4/4 passed** in 147 s, including the live tokenized-asset scan.
- The 20 s per-test limit in `tests/live.test.ts` is now shorter than a legitimate cold tokenized-asset scan. Raising it is recommended; I did not change it.

**Live dev server** (`/api/scan?mode=rwa`):

| Call | Result |
|---|---|
| While the live tests ran in parallel (shared bandwidth) | Three calls returned 502 with code **`timeout`** after the 45 s limit. Before the fix they returned `upstream_error` after 15 s. |
| Alone, call 1 | **200 partial** in 49.9 s. Coin list `fresh`; one category list timed out and was reported. |
| Alone, call 2 | **200 complete** in 15.2 s. Coin list `cached` (same `fetchedAt`, no download). |
| Alone, call 3 | **200 complete** in 0.8 s. Coin list `cached`. |

### 11.5 Remaining limitations
- **Cold start:** the store is per server instance and in memory (no Redis, as instructed). A new instance downloads the list again, and on a very slow link that first download can still exceed 45 s; the scan then fails with `timeout` and the frontend falls back to Most Traded.
- **Stale copy age:** a stale copy is served for as long as refreshes keep failing; its age is always reported.
- **Category lists:** `/coins/markets` still uses the 15 s timeout and the hour-long cache, unchanged.

### 11.6 Files changed
| Area | Files |
|---|---|
| Backend | `src/lib/lastGood.ts` (new), `src/lib/cache.ts` (`onClear` hook), `src/lib/coingecko.ts`, `src/lib/discovery.ts`, `src/lib/api/handlers.ts`, `src/app/api/scan/route.ts` |
| Client types | `src/lib/clientTypes.ts` |
| Related UI only | `src/components/app/ScanStatus.tsx`, `src/components/landing/LivePreview.tsx`, `src/components/landing/LiveScan.tsx` (timeout and comment), `src/components/app/TokenWorkspace.tsx` (price age) |
| Tests | `tests/metadataCache.test.ts` |


## 12. Release fixes (2026-12-15): scan deadline, honest metadata errors, persistence, client IP, quota governor

Full detail and test evidence: [deployment.md](deployment.md) and the test files. Backend changes only where the audit and the maintainer's instruction required them; no financial calculation, Jupiter quote logic or pool-identity rule was changed.

- `scan()` has a hard 240 s budget (`SCAN_DEADLINE_MS`): stages are raced against the remaining time, hung lookups become `timeout` issues (partial), a hung discovery stage is a failed scan, and nothing out of budget is started. Identical concurrent scans share one run, with no result reuse. `maxDuration` 300.
- `/api/token/<mint>` gained an additive `metaError` so a failed price/metadata lookup is distinguishable from "no price".
- Coin map persistence (`DATA_DIR`, metadata only, validated, atomic, original download time preserved) and `/api/health`.
- `TRUSTED_PROXY=railway` (X-Real-IP only, opt-in), verified on the live Railway edge.
- Automatic-refresh quota governor: requests carrying `x-ps-poll: 1` get `poll_paused` (429) above 10,000 CoinGecko calls per UTC day; manual requests are never blocked.
- 15 new tests (175 pass, 4 live-only skipped); the 4 live tests also pass (`LIVE=1`).
