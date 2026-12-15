# PoolSpread: final frontend refinement report

Status: **ready for product-owner review. Not accepted.** Nothing was committed, pushed or deployed. The dev server on port 3000 is still running.
Companion document: `DESIGN_REFERENCE_ANALYSIS.md` (reference inventory, section mapping, colour system).
Evidence: `artifacts/frontend-final/`. Files named `simulated-*` were produced by intercepting `/api/scan` in the browser; they are **not** live results.

---

## 1. ANT price-gap discrepancy

**Reported:** the scanner showed ANT at about $124.34 with a 748.2 bps gap. The workspace showed Pool A $123.977 and Pool B $124.56 with a 48.2 bps gap.

**What I checked:**
- **Same mint:** yes, `ANTBTZQ1EUuTxUs3tfeampxdqTWPHmwyJmcWj4xoAyNe`.
- **Same pools:** `/api/scan` and `/api/token` returned the same 15 pools and the same 7 comparable pools.
- **Data handling:** USDC-pair filter, price orientation (base token priced in USD), decimals, the 500 bps outlier rule against the median, formula `round((max/min − 1)·1e5)/10`.
- **Result:** both backend paths gave **identical** gaps when called at the same moment (102.5 bps; 78.4 bps a few minutes later).

**Verdict:** the backend calculation is correct and consistent. The mismatch came from the frontend, in two ways.
1. **The landing pool strip used a different pool set than its label.** The strip took lo/hi from the top 8 pools by liquidity, while the gap figure next to it came from all comparable pools. A small pool can set the gap without appearing in the strip.
   - **Fix:** `PoolDots` and `scanMath.priceRange/observedGapBps` use the same comparable set and formula as the backend, so the strip's two ends always reproduce the printed gap.
2. **The workspace mixed timestamps.** Its summary card showed the scanner's older snapshot gap above freshly loaded pool prices.
   - **Fix:** the workspace now computes the gap from the pools on screen (`observedGapBps(d.pools)`); the tooltip says how many comparable pools it covers.
   - **If the scanner's snapshot value differs:** it is shown beside the gap as "scanner: N" and explained ("prices have moved since").

**Why 748 vs 48 is possible:** a pool up to 500 bps above the median and another up to 500 bps below both count as comparable, so a gap close to 1,000 bps is legitimate. I could not reproduce the exact 748.2 / 48.2 values; prices had moved by the time I investigated. **No values were adjusted to match.**

**Regression tests** (`tests/gapConsistency.test.ts`, using the real `groupPools` and `scanMath` functions on a live ANT fixture):
- The backend gap equals the frontend `observedGapBps` (78.4 bps on the fixture).
- The strip's lo/hi reproduce the gap.
- A small pool 450 bps below the median sets the gap, and the old top-8 slice would have hidden it.
- A pool at 600 bps is excluded as an outlier.

**Live check after the fix:**

| Where | ANT gap |
|---|---|
| Workspace | 79.7 bps across 7 comparable pools |
| Landing preview (Most Traded) | 83.6 bps across 7 comparable pools, a later snapshot |

For SPCX, the scanner and the workspace both showed 90.6 bps.

## 2. Tokenized-asset scan failure (CoinGecko coin list)

**Live evidence** (`log-rwa-scan-502.txt`): `/api/scan?mode=rwa` returned **HTTP 502 `upstream_error`**, stage `rwa_list`, after about 15.1 s, three times in a row.

**Cause:**
- CoinGecko's `/coins/list?include_platform=true` returns about 20.8k coins. That is about 12 s gzipped, or 3.8 MB at about 28 KB/s when it isn't compressed, which often exceeds `cgGet`'s 15 s `AbortSignal.timeout` (`src/lib/coingecko.ts:20`).
- A secondary defect: a timeout during `res.json()` (the body read) escapes `cgGet`'s try/catch, so it is reported as `upstream_error` ("provider error") rather than `timeout`.
- Later in the session the same request succeeded (cache warm, about 5 s), so the failure is intermittent and depends on the connection.

**Proposed minimal backend fix, NOT applied (awaiting approval):**
1. In `loadRwa`, pass `AbortSignal.timeout(45_000)` to the `/coins/list` call. `cgGet` already accepts a signal.
2. Wrap `res.json()` so an abort during the body read maps to a 504 `timeout` `UpstreamError`.
3. Optional: cache the mint map for 24 h and serve stale data if a refresh fails.

**Frontend handling (done):**
- **Landing preview** falls back to Most Traded.
- **`/app` scanner** now does the same; before, it only showed "Scan failed". It switches automatically once, and a manual universe choice is never overridden.
- **Copy, in both places:**
  - **Showing Most Traded instead**
  - "We couldn't refresh the tokenized-asset list right now. You're viewing available results from the Most Traded market scan, updated Xs ago."
  - The technical reason is shown in small text, plus a **Retry tokenized assets** button.
- **Checked by simulation:** the banner appears, the Most Traded tab is selected, and Retry restores the tokenized-asset results once the simulated failure is lifted (`simulated-app-scanner-fallback.png`, `simulated-preview-fallback.png`).
- **Unavailable state** (both scans failed, simulated): `simulated-preview-unavailable.png`. Retry recovered live rows.

## 3. Token logos

- **Source:** CoinGecko on-chain `tokens/multi` `image_url`, keyed by **mint address**, so identity is verified by mint and never by symbol.
- **Backend change:** this needed **one additive change**, reported here. `scan()` in `src/lib/discovery.ts` now returns `images: Record<mint, url>` from the *existing* `tokenMeta` call. There are no new requests, and no existing field or behaviour changed. `ScanResponse.images` is optional on the client. The workspace already received `meta.imageUrl`.
- **Allowed sources:** `trustedLogo()` accepts only https URLs from `coin-images.coingecko.com`, `assets.coingecko.com` or `assets.geckoterminal.com`, and rejects CoinGecko's "missing" placeholder. Tested in `tests/logo.test.ts`.
- **Performance:**
  - Avatars of 32 px or less use CoinGecko's 50 px `small` variant, which is 3–12× lighter (e.g. 47.8 KB → 3.9 KB). If that variant is missing, the original URL is tried.
  - Logos load eagerly above the fold (hero preview, first 8 scanner rows, workspace header) and lazily elsewhere.
  - Each image has fixed `width`/`height` and `referrerPolicy=no-referrer`.
- **Fallback:** an initials monogram in a fixed circle stays until the image has actually loaded, then the image fades in, so there are no empty circles and no layout shift. Broken URLs keep the monogram.
- **Tokenized stocks:** the logo shown is the one CoinGecko supplies for **that token mint** (e.g. NVDAx shows its xStock image). Underlying company branding is never substituted by ticker.
- **No logo available:** some tokens have none (e.g. ANT): they show the monogram. Nothing comes from web search.

## 4. Design system and section redesign

See `DESIGN_REFERENCE_ANALYSIS.md`. In summary:
- **Tokens:** one token set in `globals.css`.
- **Semantic roles:** `gain` / `loss` / `caution` / `error` / `accent`, each with light and dark variants. Negative financial results (`loss`, rust) are separate from technical errors (`error`, red). All hard-coded hex colours were removed from components.
- **Pool deviation:** a >5% deviation from the median is now `caution`, not red.
- **Typography:**
  - Instrument Serif (`next/font`) for landing display headings, with italic accent phrases.
  - Mono eyebrows with a rule line.
  - The app keeps the sans UI type.
- **Landing compositions:** a two-column live hero, a split Problem list, the sticky product tour, the **verdict ledger** replacing the "robotic" outcome cards, a spec table for pool intelligence, a dark split for risk, a spec sheet for trust, a numbered hairline FAQ, and a full-bleed CTA band.
- **Spacing:** sections use one container (`max-w-6xl px-5`) and one band rhythm (`py-16 sm:py-20`).
- **App:**
  - Scanner: logos, a "Pool prices" strip per row (each comparable pool's real last-trade price), and the fallback banner.
  - Workspace: logo in the header; gap from the pools on screen; breadcrumb falls back to the short mint when the token isn't in a loaded scan.

## 5. Interactions and motion

The previous round's work is kept and refined:
- Nav underline and active section.
- Buttons with hover lift, press scale and focus ring.
- Preview rows: hover or focus selects the token and updates the pool strip; arrow keys move between rows; click opens the workspace.
- Scanner: filter chips, row hover edge, "Last viewed".
- Pool selection: "Buy leg"/"Sell leg" tags plus a flash.
- Quote: staged progress.
- Evidence and FAQ panels open smoothly.
- Scroll reveals and page fades.

Transitions run 150–220 ms. There are no cursor effects and no constant loops. With `prefers-reduced-motion: reduce`, all reveal blocks are visible and animations are `none` (checked in the browser).

## 6. Verification

| Check | Result |
|---|---|
| Vitest | **144 passed**, 4 skipped (live-only) |
| TypeScript (`tsc --noEmit`) | clean |
| ESLint | clean |
| `next build` | succeeds; all routes built |

**Browser checks** (headless Edge against the running dev server, live services unless marked simulated):

| What | Result | Evidence |
|---|---|---|
| Landing, desktop 1440 | Live tokenized-asset scan: SPCX, SPYx, MU, NVDAx, TSLAx with real logos | `landing-desktop-hero.png`, `landing-desktop-full.png` |
| Landing, tablet 820 | Stacked hero, full preview; no horizontal overflow | `landing-tablet-*.png` |
| Landing, phone 390 | No horizontal overflow (fixed: the product tour's grid column expanded to fit its table and overflowed on phones) | `landing-mobile-*.png` |
| Preview row hover | Selection edge plus pool strip update | `interaction-preview-row-hover.png` |
| Scanner | Logos, pool-price strips, live partial status | `app-scanner.png`, `app-mobile-scanner.png` (a **real** partial scan: 5 pool lookups timed out) |
| Scanner interactions | Row hover; filter chip | `interaction-scanner-*.png` |
| ANT workspace | 15 pools, 7 comparable, 79.7 bps, monogram (no CoinGecko logo) | `app-token-ant*.png` |
| Pool comparison | SPCX, legs tagged | `app-token-pools.png`, `interaction-pool-selection.png`, `app-mobile-token.png` |
| Token risk | SPCX Token-2022: mint and freeze authority active, permanent delegate, pausable | `app-token-risk.png` |
| Live quote | See below | `app-quote-progress.png`, `app-quote-result.png`, `app-quote-evidence.png` |
| FAQ | 8 items, native `<details>`, one open at a time, every answer non-empty | – |
| Navigation | Anchors `#how #outcomes #risk #faq` resolve; Open app, Explore the scanner, Open scanner and the preview rows link to `/app` or `/app#mint` | – |
| Console | No exceptions | – |

**Live quote** (SPCX, $250, public taker, Raydium CLMM → Orca Whirlpool):
- **Routing:** both legs pool-exact, 100% through the selected pool.
- **Result:** **Not profitable**. Sell out 249,022,795 − in 250,000,000 = −977,205 raw; minus 1,438 network cost = **−978,643** raw (−$0.98).

An earlier same-pool quote came back **Unverified** because the CoinGecko freshness lookup failed live. The app reported this as unverified with the reason, not as a loss.

## 7. Limitations

- **Coin-list timeout:** the proposed backend fix (§2) is **not applied**. Until it is, the tokenized-asset scan can still fail on slow connections; the fallback covers it.
- **Exact ANT figures:** I could not reproduce 748.2 / 48.2 bps; I diagnosed the methodology instead.
- **Not observed live:** "Verified positive" has never appeared. Wallet connection was not tested in a real wallet.
- **Simulated captures:** the fallback and unavailable screenshots come from simulated responses.
- **Some tokens have no CoinGecko logo:** they show a monogram by design.
- **Full-page screenshots:** these render the sticky tour panel at its first position, which leaves a gap beside the steps. In normal scrolling it follows the steps.
- **Smooth accordions:** they need `::details-content` support (recent Chromium); other browsers open them instantly.

## 8. Files changed in this round

| Area | Files |
|---|---|
| Frontend | `src/app/globals.css`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/components/ui.tsx`, `src/components/styles.ts`, `src/components/scanMath.ts`, `src/components/PoolDots.tsx` (new), `src/components/outcomes.ts` (new), `src/components/landing/LivePreview.tsx`, `src/components/landing/ProductTour.tsx`, `src/components/landing/Chrome.tsx`, `src/components/app/Scanner.tsx`, `src/components/app/ScanStatus.tsx`, `src/components/app/Workspace.tsx`, `src/components/app/TokenWorkspace.tsx`, `src/components/app/ExecutionPanel.tsx` |
| Client types and copy | `src/lib/clientTypes.ts` (`images?`), `src/lib/copy.ts` (`price_outlier` tone → caution) |
| Backend, additive | `src/lib/discovery.ts` (`images` in the scan result, from the existing metadata call) |
| Tests | `tests/gapConsistency.test.ts`, `tests/logo.test.ts`, `tests/fixtures/ant_pools_live.json` |

---

## 9. Follow-up: milk palette, focus-in sections, cursor feedback, risk panel (2026-12-15)

Requested by the product owner after review. Evidence: `artifacts/frontend-milk/`.

### Palette (all pages)
- **Tokens:**
  - canvas `#eef2ea`
  - surface `#fbfbf6` (milk)
  - surface-2 `#f3f5ee`
  - line `#dbe2d8`
  - muted `#61706a`
- **Background:** a fixed body gradient (milk at the top, sage towards the bottom, a faint mint light top-right) runs behind every page.
- **Light surfaces:** cards and bands carry a semi-transparent milk-to-mint wash, so hover colours still show and the light areas blend with the dark green sections.

### Sections come into focus (landing page)
- **Effect:** each section after the hero arrives blurred and transparent (about 14 px blur, 30% opacity), then sharpens as it rises. The effect is scroll-linked (`animation-timeline: view()`, range `entry 0%–55%`).
- **Timing:** a section is fully sharp by the time its top reaches the middle of the screen, so content is never held back. Measured: top at 720 px → blur 6.9 px, opacity 0.66; top at 450 px → sharp.
- **Other browsers:** where scroll timelines are unsupported (Firefox, older Safari), the class-based reveal is used, now with a stronger blur.
- **Reduced motion:** all of it is off.

### Cursor feedback (all pages)
This was explicitly requested now, superseding the earlier "no cursor-following effects" rule.
- **Halo:** a soft light follows the pointer anywhere: multiply on light areas, screen on dark ones.
- **Spot reaction:** every section and main card marked `data-spot` lights up where the pointer is, and cards also lift their outline.
  - **Landing:** all sections, the live preview and the tour panel.
  - **App:** scanner table, token summary, pool table, risk panel and execution panel.
- **Click:** a single ring.
- **Scope:** one rAF-batched listener (`src/components/CursorFX.tsx`, mounted in the root layout). Mouse and trackpad only; off on touch devices and under reduced motion. There are no continuous loops.

### Risk panel
- **Grouping:** findings are grouped as **Needs attention / Issuer controls / Good to know**, each with a count, a one-line explanation, a coloured rail and an icon.
- **Addresses:** shown as short copyable chips instead of 44-character strings inside sentences.
- **Shared sentence:** the issuer sentence the server appends to every issuer-controlled finding is shown once at the top.
- **Extensions:** shown as a grid of small cards.
- **Data:** the server response is unchanged; this is presentation only.

### Checks
- Vitest: 160 passed, 4 skipped.
- tsc, ESLint and `next build`: clean.
- In the browser: no console errors.


## 10. Release pass (2026-12-15)

Detail: `RELEASE_FIXES_REPORT.md`. Frontend changes: the cursor spotlight (per-move style cost) is gone, leaving the halo, the click ring and CSS-only card hover; automatic refresh (scanner 90 s, token page 30 s, visible and active tabs only, never quotes or risk); honest messages when a price lookup or pool load fails; tablet widths use the card list below 1024 px; skip link; per-token page title; the wallet stylesheet no longer loads Google Fonts; strict Content-Security-Policy verified with the mock-wallet flow (0 console errors) locally and on the live URL. Screenshots: `artifacts/release-final/` and `artifacts/railway-production/`.
