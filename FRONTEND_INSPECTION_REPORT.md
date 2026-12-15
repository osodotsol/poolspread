# PoolSpread – Frontend Inspection Report (Stage 2A)

Date: 2026-12-14. Scope: inspection and local preview only. **No frontend or backend code was changed**; nothing committed or deployed; no credentials printed.
Status: **awaiting product-owner review. The frontend is NOT accepted.**

## 1. How this was inspected

- Read every frontend file (6 components, `page.tsx`, `layout.tsx`, `globals.css`, `Providers.tsx`) line by line (477 lines in total).
- Started `npm run dev` and called the real APIs with live CoinGecko, Jupiter and Solana RPC data (see §6).
- Rendered the page in headless Edge at 1440×1100 and 390×844 and looked at the screenshots.
- **Not verified:** any wallet-connected flow in a browser (no wallet extension available to automation), real click-through interaction, and mobile behaviour on a real device. These are the reason you need to use it yourself.

## 2. Component inventory

| File | Lines | Role |
|---|---|---|
| `src/app/page.tsx` | 18 | Shell: header, `<Terminal/>`, footer with CoinGecko/GeckoTerminal/Jupiter attribution |
| `src/app/layout.tsx` | 29 | Fonts (Geist, loaded from Google at build/dev), metadata |
| `src/app/globals.css` | 28 | Dark theme variables, Tailwind v4 theme tokens |
| `src/components/Providers.tsx` | 13 | Solana wallet adapter (Wallet Standard auto-detect, `autoConnect`) |
| `src/components/Terminal.tsx` | 29 | Two-pane layout; selection state; `#<mint>` deep link |
| `src/components/Scanner.tsx` | 72 | Left pane: RWA / Top-volume modes, filter box, rescan, token list |
| `src/components/TokenDetail.tsx` | 96 | Pool table, quote panel host, token-risk panel (`Risk`) |
| `src/components/QuotePanel.tsx` | 132 | Wallet button, buy/sell pool pickers, size, Quote, Round-trip, result cards, leg route tables |
| `src/components/Badges.tsx` | 26 | Badge, state/identity/flag badges |
| `src/lib/format.ts`, `clientTypes.ts` | 18 / 16 | Formatting helpers (shared), wire types |

Single page app (`/`) only; no other routes.

## 3. Feature map

| Feature | Implemented | Where | Real-data check (API level) |
|---|---|---|---|
| Trading dashboard | Two-pane terminal (scanner left, detail right); stacked on small screens | `Terminal.tsx` | Renders; looked at in screenshot |
| Token scanner + filter | Yes. Columns: token, pools listed/comparable, "CG gap", liquidity. Text filter on symbol or mint prefix | `Scanner.tsx` | RWA scan: 16 tokens, 15 groups, `complete`, 13 s cold. Top: 16 tokens, 7 groups, `complete`, 9 s |
| RWA discovery | Yes (default mode; "RWA" badge) | `Scanner.tsx` | Live: SPCX, MU, NVDAx, TSLAx, … |
| Token details | Header, 10-column pool table, flags, last trade | `TokenDetail.tsx` | SPCX: 12 pools, all `fresh` |
| DEX / pool comparison | Pool table + per-pool "Round trip" (top 3 quotable) | `TokenDetail.tsx`, `QuotePanel.tsx` | Table verified; round trip not run |
| Two-leg quote panel | Buy/sell selectors, size presets, result card with exact amounts, route hops, identity badge, expiry countdown | `QuotePanel.tsx` | Live Jupiter quote via API: Raydium CLMM → Orca, $250, `not_profitable`, both legs `pool-exact` |
| Token risk panel | Authorities, extensions, findings, holders | `TokenDetail.tsx` (`Risk`) | Live: Token-2022 findings shown. Holders unavailable (public RPC 429) |
| Wallet connection | Wallet Standard modal, `autoConnect`; wallet only supplies the quote `taker`; nothing signed | `Providers.tsx`, `QuotePanel.tsx` | "Select Wallet" button renders. **Connected flow unverified** |
| Navigation / deep links | `#<mint>` opens a token; no routes | `Terminal.tsx` | Deep link rendered correctly in the screenshot |

## 4. Defects and UX weaknesses

Severity: **H** blocks a truthful UI or core use, **M** noticeable, **L** polish.

### 4.1 Backend integration gaps (the contract added in Stage 1)

| # | Sev | Finding |
|---|---|---|
| I1 | **H** | **Partial scans are invisible.** `Scanner.tsx` never reads `status`, `issues`, `succeededTokens` or `failedTokens`. A `partial` scan shows exactly like a complete one, so missing tokens look like "not multi-pool". Required behaviour: show successful rows plus a visible banner ("14 of 16 tokens scanned; 2 failed: rate limited"), and allow retry. |
| I2 | **H** | **Failed-scan detail lost.** On non-2xx the component keeps only `error` and drops `status`/`issues`. It shows "Scan failed: upstream_error" with no reason, no retry hint (`retry-after` ignored) and no partial results. |
| I3 | **H** | **Unknown freshness looks like "n/a".** `TokenDetail` maps `stale == null` to a dim "n/a". It cannot tell "freshness check failed" (`freshness: "unknown"`, with a reason) from "not checked" (pool beyond the first 8). Neither explains itself. `freshness`/`freshnessReason` are unused. |
| I4 | M | Quote result ignores `freshness.buyStatus/sellStatus`; only `reasons` show. `freshness_unknown` text exists but the card never shows last-trade age or why. |
| I5 | M | `Scanner` "tokens scanned" footnote prints `scannedTokens` as if all succeeded. |
| I6 | M | Risk panel: "Holder data unavailable: RPC rate-limited … Set SOLANA_RPC_URL" is developer text shown to an end user. |
| I7 | L | Quote `leg.kind` is shown as raw code (`no route`, `rate limited`) rather than the `REASON_TEXT` wording. |

### 4.2 Functional defects

| # | Sev | Finding |
|---|---|---|
| F1 | **H** | **Hash navigation breaks after the first click.** `Terminal`: `sel = picked ?? hash`. Once a token is clicked, `picked` wins forever, so browser Back/Forward and manual `#mint` edits are ignored. The URL changes but the view does not. Also `replaceState` is used, so there is no history at all. |
| F2 | M | **Stale result stays on screen after changing inputs.** Changing the buy/sell pool or size leaves the previous result visible (only the expiry badge ages). Easy to misread as the quote for the new selection. |
| F3 | M | **No way to open a token not in the scan list.** The filter only filters scanned rows; pasting a mint filters to nothing. Only a manual `#<mint>` in the URL works. |
| F4 | M | Selected pools in the quote panel are not warned when flagged (`price_outlier`, `low_liq`, `inactive`). The dropdown lists them like healthy pools. |
| F5 | M | The scanner and detail fetch with no retry on error; errors are a single red line. Risk and token panels have no retry button. |
| F6 | L | Detail header shows `mint.slice(0,4)` as a temporary symbol while loading. |
| F7 | L | `dir = q.inputMint.startsWith("EPjF")` identifies USDC by a 4-character prefix instead of the constant. |
| F8 | L | Dev only: Next's fonts fetch from Google, and dev logged repeated "429 Too Many Requests, retrying" for the font download. The page still rendered (fallback or cached). Self-hosting the font would remove the build-time network dependency. |

### 4.3 Visual and UX

| # | Sev | Finding |
|---|---|---|
| V1 | **H** | **Mobile (390 px): scanner is cut off.** The 4-column scanner grid overflows horizontally; "Pools", "CG gap" and "Liq" are clipped with no horizontal scroll, so on a phone you cannot read pools/liquidity. The scanner panel is fixed at 42 vh, leaving little room. |
| V2 | **H** | **Attribution is only in the footer.** The requirement is attribution adjacent to the relevant tables. Neither the scanner list (CoinGecko), the pool table (CoinGecko + GeckoTerminal on-chain data), nor the risk panel has a nearby credit. The API already returns an `attribution` object that the UI ignores. |
| V3 | M | **Mobile pool table**: usable only by horizontal scroll across 10 columns, with no hint that it scrolls; the key columns (price, liquidity, flags) are off-screen. |
| V4 | M | Loading states are plain text ("Scanning CoinGecko pools… ~15s"), with no skeletons or progress. Cold RWA scans take 13 s. |
| V5 | M | Empty state "No multi-pool tokens in this scan" is shown for any empty result including failures (see I1). |
| V6 | M | "CG gap*" in the scanner reads like an opportunity metric (up to 126 bps) even though it is explicitly "NOT an executable spread". The disclaimer is 10 px grey at the bottom. A user can still read it as an arbitrage signal. This is the main product-honesty risk in the UI. |
| V7 | L | Very small type (10–11 px) is used for most labels, disclaimers and badges; low-contrast grey (`--dim`) on near-black. Hard on mobile and for accessibility. |
| V8 | L | No keyboard focus styles beyond defaults; scanner rows are `<button>`s (good) but have no `aria-selected`/labels; wallet-disabled buttons give no inline reason for "Quote" being disabled other than the amber note. |
| V9 | L | Whole page is `overflow: hidden` on `body`; relies on inner scroll containers. Works, but the on-screen Next dev badge overlaps the footer in dev. |

### 4.4 What looks good (kept as is)

- Clear information hierarchy on desktop: scanner left, pool table, quote panel, risk panel stacked in a readable order.
- Pool-identity honesty: `POOL-EXACT` / `DEX-RESTRICTED · REJECTED` badges and route hop tables.
- Neutral, calm wording on token-risk findings.
- "Quotes only: no signing, no execution" is stated in the header and wallet note.
- Quote expiry countdown, exact amounts via BigInt formatters.

## 5. Recommended improvements (not started; for your direction)

**Before you approve (small, no redesign):**
1. Scan banner for `partial` / `failed` using `status`, `issues`, `succeededTokens`, `failedTokens`; plain-language reasons; retry; honour `retry-after`. (I1, I2, I5, V5)
2. Freshness cell: `fresh` / `stale` / "unknown (why)" / "not checked". Show freshness status in the quote result. (I3, I4)
3. Per-table attribution lines using the API's `attribution` object, next to the scanner list, the pool table and the risk panel (CoinGecko vs GeckoTerminal as appropriate). (V2)
4. Fix hash navigation (single source of truth, `pushState`, Back/Forward). (F1)
5. Mobile scanner: horizontal scroll or a 2-line row layout, and a taller panel. (V1, V3)

**Then:**
6. Clear or grey-out the quote result when inputs change; warn on flagged pools. (F2, F4)
7. Mint/paste search that opens any token. (F3)
8. Replace "CG gap*" with a clearly de-emphasised "last-trade gap (not executable)" label and move the disclaimer next to the number. (V6)
9. Skeleton/progress states and retry buttons. (V4, F5)
10. Larger minimum text size and contrast; user-readable risk-panel messages. (V7, I6)
11. Self-host fonts. (F8)

Nothing above removes an existing feature or needs a visual redesign.

## 6. Live checks performed against the running server (no values fabricated)

| Call | Result |
|---|---|
| `GET /` | 200, ~0.2 s |
| `GET /api/scan?mode=rwa&limit=16` | 200, `status: complete`, 16/16 tokens, 15 groups, `issues: []`, 13.4 s (cold) |
| `GET /api/scan?mode=top&limit=16` | 200, `status: complete`, 16/16, 7 groups, 8.9 s |
| `GET /api/token/<SPCX mint>` | 200, 12 pools, all `freshness: fresh`, 5.5 s |
| `GET /api/token/<mint>/risk` | 200, Token-2022, 7 findings; holders unavailable (public RPC rate-limited) |
| `POST /api/quote` (public test pubkey as taker, $250, Raydium CLMM → Orca) | 200, `not_profitable`, both legs `pool-exact`, freshness `fresh`, 4.6 s |

Partial/failed scan responses were not triggered against live services (cannot be induced safely); they are covered by the stubbed regression tests only, and **the UI has never been exercised against them** (see I1).

Setup state: `.env.local` has the CoinGecko key set; `JUPITER_API_KEY` and `SOLANA_RPC_URL` are blank, so Jupiter runs keyless (0.5 RPS, quotes serialized) and holder concentration shows as unavailable.

## 7. Open questions for the product owner

1. Is "RWA / tokenized" the intended default view, with "Top volume" secondary?
2. Should the scanner stay a ranked "price-gap" list, or lead with executable results? (V6)
3. Mobile priority: must it be fully usable on a phone for the first release?
4. Do you want a pasted-mint search (F3) in the first iteration?
5. Do you want to provide a private Solana RPC and Jupiter key so holder data and faster quotes can be evaluated?

## 8. Status

Local preview running at `http://localhost:3000`. **Waiting for your hands-on review.** No frontend improvement will be implemented before your feedback, and frontend acceptance requires your explicit approval.
