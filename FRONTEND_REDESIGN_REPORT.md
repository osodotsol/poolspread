# PoolSpread — Frontend Redesign Report

**Direction:** Split-Tone Precision Desk
**Latest pass:** UX polish and interaction refinement, 2026-12-15 (Part A below)
**Status:** Implemented and verified locally. **Not accepted.** Acceptance requires the product owner's personal inspection and explicit approval.

Part A describes this polish pass. Part B is the original redesign record from 2026-12-14. Where they disagree, Part A is current.

New screenshots and evidence logs: `artifacts/frontend-polish/`. First-pass captures: `artifacts/frontend-redesign/`.

---

# Part A — Polish pass (2026-12-15)

## A1. Why the landing preview said "Live data unavailable"

### What the old preview did

`LivePreview` made one request to `/api/scan?mode=rwa&limit=16` and treated any failure the same way: a non-2xx response, a body that was not JSON, or a network error all became the single line "Live data unavailable". It had no client timeout, gave no reason, offered no retry and ignored the `issues[]` the server returns. Below that line it left a large, mostly empty table.

### What makes the server return a failure

`handleScan` returns **HTTP 502 `upstream_error`** when the scan's status is `failed`. That happens in two cases:

1. **The tokenized-asset list fails.** Every RWA scan first downloads CoinGecko's full coin list, `/coins/list?include_platform=true` (20,806 coins). That list is cached for 1 hour, so this happens on the first scan after a server start and again whenever the hour runs out. If it fails, the whole scan fails.
2. **All 16 per-token pool lookups fail.** These are cached for only 30 s, so almost every landing visit repeats them.

Every CoinGecko request has a **15 s budget**, set by `AbortSignal.timeout(15000)` in `cgGet`, and that budget also covers downloading the response body. A request that runs out of time becomes `timeout`.

### Evidence collected on this machine, against the running dev server

| Check | Result | File |
|---|---|---|
| Cold `/api/scan` (8 runs, spaced past the 30 s cache) | 1.6–**46.6 s**. 3 of 8 runs were **partial**: 2–6 of 16 token lookups failed with `timeout` or `upstream_error`. | `log-scan-probe.txt` |
| `/api/scan` every ~45 s for ~27 min (29 polls) | All HTTP 200. Many partial: up to 3 of 16 tokens lost; scans took up to 40.5 s. | `log-scan-watch.txt` |
| `/coins/list`, replaying the server's exact rule (15 s covering headers and body) | **2 of 3 timed out at 15.0 s.** The third finished in 11.9 s. The two failures overlapped with a concurrent download, so bandwidth was shared. | `log-coinslist-15s-replay.txt` |
| `/coins/list` without compression | 3.8 MB in 136 s (about 28 KB/s) | `log-coinslist-uncompressed.txt` |
| Real browser (headless Edge), landing page | No console errors. The scan request completed (4–17 s), and the preview rendered real rows. | — |

### Conclusion

The failure originates upstream. CoinGecko responses on this connection sit close to the server's 15 s timeout. When the coin list, or every token lookup, misses that budget, the scan fails with HTTP 502, and the old preview could only show its generic message.

**Not observed in this session:** an actual HTTP 502 from `/api/scan`. The server reloaded the coin list successfully at about 12 s, just inside the budget, while I was watching. I therefore cannot prove which failure you saw. The mechanism above, and the near-misses it produced, are measured, not guessed.

### Backend correction required (not made)

I did not change the backend. Recommended changes, for your decision:

1. Load `/coins/list` with a longer timeout (for example 45 s). It is a once-an-hour background download, not a user-facing request.
2. Keep the Solana-mint map from `/coins/list` for 24 h. It changes rarely.
3. On a failed reload, serve the last good coin list instead of failing the scan.
4. Optionally cache the per-token pool lookups for longer than 30 s, for example 60–120 s. That reduces how often the landing page triggers 16 fresh CoinGecko calls.

### Frontend changes made

- **One scan for the whole landing page** (`src/components/landing/LiveScan.tsx`), shared by the hero preview and the product walkthrough.
- **A 90 s client timeout.** While waiting, the preview shows elapsed seconds and, after 12 s, explains that the provider is slow.
- **A real fallback.** If the tokenized-asset scan fails, the preview runs the "Most traded" scan, which does not need the coin list. A banner says so and gives the reason, for example "Tokenized-asset scan unavailable: no response in time (tokenized-asset lists)".
- **A compact unavailable state.** When both scans fail, the preview shows the reason for each, plus **Retry** and **Open scanner**, and no empty table.
- **Exact server reasons.** The text comes from the server's `error` and `issues[]` codes, using the existing wording in `src/lib/copy.ts`.

The fallback and unavailable states were verified with simulated server responses (see A5). Retry was verified to recover to live rows.

## A2. Landing page

**Hero (dark, two columns; stacked on mobile).**
- **Left:** a mono label, the headline "A price gap isn't [a trade.]", the supporting line, "Explore the scanner" (to `/app`) and "See how it works", and four trust indicators: quotes only, nothing is signed, no custody or sign-up, never promises profit.
- **Right:** the compact live scanner.
- **Bottom:** a status strip with real values only: scan status, tokens loaded, age, sources.
- **Inspiration:** the attached dark hero, borrowed as a fine grid, framed corner ticks and mono labels. No imagery, charts or invented figures.

**Live scanner preview.**
- **Rows:** the top 5 tokens with at least two comparable pools. Columns: token, median price, pools (listed/comparable), observed gap, liquidity.
- **Selection:** click a row or use ↑/↓ (`aria-pressed`). Under the rows, a strip plot shows each comparable pool's real last-trade price, sized by liquidity, plus an "Open {token} workspace" link to `/app#<mint>`.
- **Status:** shows "Live", or "Live · partial 14/16", with the age.

**Interactive walkthrough** (`#how`). It replaces both the old "How it works" cards and the old "Product showcase" section.
- **Four steps:** Discover, Compare, Verify, Decide.
- **Desktop:** sticky storytelling. The steps scroll on the left, one panel stays in view on the right and follows the step in the middle of the screen. Each step is also a button, and dot tabs sit under the panel.
- **Mobile:** each step carries its own panel. Decide is omitted there because the Outcomes section follows directly.
- **Data:**
  - It follows the token selected in the hero.
  - **Compare** shows that token's real pools.
  - **Verify** names two real pools but is labelled "Real pools · no quote requested" and shows no amounts.
  - Without live data, every panel is a labelled "Illustration · no numbers".
  - No result or profit is ever shown.

**Other sections.** All kept, tightened (see A3), with scroll reveal:
- Problem
- Outcomes
- Pool intelligence (now four columns)
- Token risk (dark)
- Trust
- FAQ: two columns, with a sticky heading and an "Open the scanner" button
- Final CTA
- Footer

## A3. Spacing

- **Sections:** `py-14`/`sm:py-16` (56/64 px), down from `py-20`/`sm:py-24` (80/96 px).
- **Header to content:** 32 px, down from 48 px.
- **Headings:** they sit beside their intro on wide screens instead of above it.
- **Width:** one content width, `max-w-6xl`.
- **Cards:** padding 20–24 px, gaps 12 px.
- **Desktop landing height:** 7,168 px → **5,479 px**, with a richer hero and a new interactive section.
- **Mobile height:** about 11,300 px → **10,832 px**.
- **App:** the main padding is a little smaller.
- **App stagger:** each row's delay is now 30 ms, capped at 8 rows. It was 110 ms per row, which left the 12-row pool table visibly half-empty for more than a second (see `artifacts/frontend-redesign/token-full.png`).

## A4. Interactions (150–220 ms unless noted)

- **Navigation:**
  - An underline grows from the left on hover.
  - Scroll-spy marks the section in view (`aria-current`).
  - The header gains a border and a shadow once you scroll.
  - The mobile menu is a real toggle (`aria-expanded`), and Escape closes it.
- **Buttons:** lift 1 px with a soft shadow on hover, settle to scale .98 when pressed, and show a focus ring on `:focus-visible`. Arrow icons nudge right on hover. Disabled buttons do not move.
- **Scanner (`/app`):**
  - Token rows: a background tint and an inset left edge on hover.
  - **Last viewed:** the token you opened last is highlighted, with a "Last viewed" tag.
  - **Universe switch:** the indicator slides between the options, and arrow keys move the selection.
  - **Filters:** active filters show as removable chips, with "Clear all". The checkbox and select tint when active, the search field has a focus ring, and the result count fades when it changes.
- **Pool selection:**
  - The pressed Buy or Sell button flashes once.
  - The row gets a "Buy leg", "Sell leg" or "Both legs" tag and a coloured left edge: accent for buy, dark for sell.
  - The matching select in the execution panel flashes once.
  - The Swap icon rotates.
- **Expandable panels:** Technical evidence, the round-trip rows and the FAQ animate their height where the browser supports it (`::details-content` with `interpolate-size`). Elsewhere they open instantly.
- **Quote progress:**
  - An indeterminate progress bar and an elapsed-time counter.
  - All five stages are listed as "running" or "queued". None is ticked before the server responds. After 20 s, a note explains Jupiter's queue.
  - When the response arrives, the stages resolve in order, each with its own icon.
- **Feedback:**
  - Every notice shows a tone icon: info, warning, error or success.
  - The outcome band shows a check, a cross or a warning icon.
  - The quote-failure box shows an error icon.
- **Scroll:** sections reveal once as they enter the viewport (opacity, 14 px rise, 4 px blur to sharp, 500 ms), and grouped cards follow with a 60 ms stagger. Blocks that are already visible never hide. Without JavaScript, everything is visible.
- **Page transitions:** moving between the landing page and the app uses React's `<ViewTransition>`: a 150 ms fade out and a 220 ms fade-up in.
- **No decoration loops.** The only repeating animations are the existing "live" dot, skeleton shimmer and spinners, plus the progress bar, which runs only while a quote is pending.
- **`prefers-reduced-motion`** turns off every animation, transition, reveal and view transition. Verified: with reduced motion emulated, 0 reveal blocks are hidden.
- **Smooth scrolling:** `data-scroll-behavior="smooth"` was added to `<html>`, as Next.js asked in a console warning.

## A5. Screens inspected (`artifacts/frontend-polish/`)

Captured with headless Edge against the running dev server, using live CoinGecko, Jupiter and Solana RPC, except the two `simulated-` files.

| File | What it shows | Source |
|---|---|---|
| `landing-hero.png`, `landing-full.png` | Desktop hero with the live preview; full page | Live |
| `mobile-landing-hero.png`, `mobile-landing-full.png`, `mobile-menu.png` | 390 px landing page and menu | Live |
| `tour-compare.png`, `tour-verify.png` | The walkthrough following MU, selected in the hero | Live |
| `faq.png` | FAQ accordion | — |
| `app-scanner.png`, `app-scanner-filters.png`, `app-scanner-last-viewed.png` | Scanner, filter chips (6 of 15 tokens), last-viewed highlight | Live |
| `app-token.png`, `app-pool-selection.png` | Token workspace with leg tags and edges | Live (SPCX, 12 pools) |
| `app-quote-progress.png` | Quote in flight: stages queued, progress bar | Live |
| `app-quote-result.png`, `app-quote-evidence.png` | **Real live quote:** $250, Raydium CLMM → Orca Whirlpool, both legs pool-exact, **Not profitable**, −$1.2236 (−48.9 bps). Raw: 248,777,213 − 250,000,000 = −1,222,787; minus 819 network = −1,223,606. | Live |
| `mobile-app-scanner.png`, `mobile-app-token.png` | 390 px app | Live |
| `simulated-preview-fallback.png` | The RWA scan answered with the server's own 502 body (`rwa_list`/`timeout`); "Most traded" is real and live | **Simulated failure**, real fallback data |
| `simulated-preview-unavailable.png` | Both scans answered with 502 bodies: compact unavailable state. Retry, once the interception was removed, loaded live rows. | **Simulated** |

How the simulations were made: the browser intercepted `/api/scan` and returned HTTP 502 with the exact body shape `handleScan` produces for a failed scan. Nothing else was altered.

## A6. Verification

| Check | Result |
|---|---|
| `npx vitest run` | **137 passed, 4 skipped** (live-only), 0 failed |
| `npx tsc --noEmit` | exit 0 |
| `npx eslint .` | exit 0 |
| `npx next build` | Exit 0. `/` and `/app` are static; the 5 API routes are dynamic. |

Browser checks (headless Edge, live services):
- **Hero preview and walkthrough:**
  - The preview loads real rows.
  - Row click and ↑/↓ selection work (verified via `aria-pressed` and focus).
  - The walkthrough follows the selected token.
  - Scroll-spy marks "How it works".
- **FAQ:** opening one question closes the others. All 8 answers have content.
- **Links and anchors:**
  - `#how`, `#outcomes`, `#risk`, `#faq`, `#problem`, `#pools` and `#trust` all exist.
  - 7 links on the landing page point to `/app`.
  - "Explore the scanner" leads to `/app`. "Open app" leads to `/app`, and the logo leads back to `/`. No console errors.
- **Scanner:** the filters, chips, Clear all and the universe switch work.
- **Token workspace:** Analyze, the deep link `/app#SPCX…`, Back/Forward, and Back to the scanner with the last-viewed highlight all work.
- **Quote:** a live quote with a pasted public address returned Not profitable. Technical evidence expands.
- **Mobile at 390 px:** 0 px horizontal overflow on the landing page, the scanner and the token page.
- **Reduced motion:** all content is visible.

**Preserved:**
- **Workflow:** scanner, token selection, pool comparison, public-address quoting, wallet button, risk panel, technical evidence, deep links.
- **Failure handling:** partial-scan and failed-scan notices.
- **Contracts:** every backend contract. **No backend file was changed.**
- **Wallet connection:** still not exercised; a headless browser has no wallet extension.

## A7. Files changed in this pass

- **New:**
  - `src/components/landing/LiveScan.tsx` (shared scan, fallback, failure reasons)
  - `src/components/landing/ProductTour.tsx`
  - `src/components/landing/Chrome.tsx` (header with scroll-spy, reveal observer, page transition, hero status strip)
  - `src/components/scanMath.ts` (median price and format helpers, moved out of `Scanner.tsx`)
- **Rewritten:**
  - `src/app/page.tsx`
  - `src/components/landing/LivePreview.tsx`
- **Edited:**
  - `src/app/globals.css` (motion tokens, reveal, flash, progress, smooth details, view transitions, reduced motion)
  - `src/app/layout.tsx` (`data-scroll-behavior`)
  - `src/app/app/page.tsx`
  - `src/components/styles.ts` and `src/components/ui.tsx` (button states, sliding segmented control, notice icons, logo transition)
  - `src/components/app/Workspace.tsx`, `Scanner.tsx`, `TokenWorkspace.tsx` and `ExecutionPanel.tsx`
- **No new packages.**

## A8. Remaining limitations

- **Root cause not reproduced end-to-end.** The upstream timeout mechanism is measured, but no HTTP 502 occurred while I was watching (see A1). The backend fixes in A1 are recommendations, not changes.
- **Scans are slow.** First loads still take 5–45 s and are often partial. The UI now explains this, but only the backend changes in A1, or a faster network or plan, make scans faster.
- **Simulated failure captures.** The fallback and unavailable states were captured from intercepted responses, not from a real outage.
- **No positive outcome observed.** No live pairing has produced Verified positive. None is shown or invented.
- **Wallet connection untested.** It remains untested in a headless browser.
- **Browser support for animations:**
  - Smooth height animation for expandable panels needs Chromium 131+ (`::details-content`). Other browsers open them instantly.
  - View transitions need a supporting browser. Elsewhere navigation is simply instant.
- **Dev-only indicator.** The "N" badge in the captures is the Next.js dev indicator.
- **Nothing was committed, pushed or deployed.** The dev server on port 3000 is still running.

---

# Part B — Original redesign (2026-12-14)


## 1. What changed

### Routes

| Route | Before | Now |
|---|---|---|
| `/` | The trading terminal | Public landing page (server-rendered, static) |
| `/app` | — | Trading workspace: the scanner and the token workspace |
| `/app#<mint>` | — | Token workspace for that mint. A direct reload or a shared link opens the same token. |
| `/#<mint>` | Token deep link | Forwarded to `/app#<mint>` before the page renders. Only values shaped like a Solana address are forwarded. |

Back and Forward move between the scanner and the tokens you opened. The URL hash is the only navigation state. This also fixes the inspection-report defect where history stopped working after the first token click.

### Backend

No backend module, API route, financial calculation or security control was changed. The frontend uses the existing contracts as they are. Only two client-side support files changed:

- `src/lib/clientTypes.ts`: type-only re-exports, plus the `attribution` and failed-scan body types.
- `src/lib/copy.ts`: new. User-facing wording for reason codes, issue codes and Token-2022 extensions.

`tests/security.test.ts` still passes. It checks that client files import server modules only as types, that the codebase contains no signing or sending APIs, and that there are no `NEXT_PUBLIC_` variables.

### Files

- **Rewritten:**
  - `src/app/globals.css`: design tokens, motion and the reduced-motion override, focus styles, and wallet-button styling.
  - `src/app/layout.tsx`: fonts, metadata and the legacy-link forward.
  - `src/app/page.tsx`: the landing page.
- **New:**
  - `src/app/app/page.tsx`
  - `src/components/styles.ts`
  - `src/components/ui.tsx`
  - `src/components/landing/LivePreview.tsx`
  - `src/components/app/Workspace.tsx`, `Scanner.tsx`, `ScanStatus.tsx`, `TokenWorkspace.tsx`, `ExecutionPanel.tsx` and `RiskPanel.tsx`
- **Removed** (replaced, with every feature carried over): `src/components/Terminal.tsx`, `Scanner.tsx`, `TokenDetail.tsx`, `QuotePanel.tsx` and `Badges.tsx`.
- **No new packages.** The redesign uses Geist (already installed), Lucide, Tailwind v4 and CSS-only motion.

---

## 2. Milestones

### M1: Inspection and plan
Done. See `FRONTEND_INSPECTION_REPORT.md` and `FRONTEND_REDESIGN_PLAN.md`.

### M2: Landing page and route compatibility

The navigation has How it works, Features, Market scanner, FAQ and Open app, plus a mobile menu. The sections, in order:

1. **Hero.** Headline, supporting copy and both CTAs as specified. The preview is the **live** scanner: the real `/api/scan` result, top 5 tokens. It is labelled "Live", or "Live, partial" when the scan was incomplete. Beside it is a numberless sketch of the execution check.
2. **The problem.** Why a displayed price is not the price you get.
3. **How it works.** Discover, compare, verify, decide.
4. **Product showcase.** The scanner and the execution desk.
5. **Three possible outcomes.**
6. **Pool intelligence.**
7. **Token risk context.** A dark section.
8. **Trust and transparency.** Data sources and known limitations, including the measured result that none of about 45 tested pool pairings produced a positive quoted round trip.
9. **FAQ.** Seven questions.
10. **Final CTA.**
11. **Footer.** Links to CoinGecko, GeckoTerminal, Jupiter and the Solana RPC source.

The landing page contains no invented numbers. The live preview shows real scan data, or a plain "unavailable" message if the scan fails.

### M3: Market scanner (`/app`)

- **Universes:** "Tokenized assets" (RWA) and "Most traded", via a segmented control. Each universe keeps its own result, so switching back is instant.
- **Search:** by symbol, name or mint. A pasted mint that is not in the scan offers "Analyze it directly".
- **Filters:** "Comparable pools only" and a minimum-liquidity filter. Every column is sortable and announces its sort state (`aria-sort`).
- **Columns:** token (with name and short mint), median price, pools as listed / comparable, **Observed gap**, liquidity, 24h volume, and Analyze. Each column header has an explanation. The gap is described as "an observation, not a tradeable profit".
- **Counts and freshness:** a result count ("15 of 15 tokens · 16 scanned · updated 0s ago") and a Refresh button.
- **Scan status, from `status`, `issues[]`, `succeededTokens` and `failedTokens`:**
  - **Partial scan:** an amber notice says "the results below are real but incomplete". It shows "14 of 16 tokens loaded", the issues grouped by stage and cause, and a "which tokens" list. The rows that did load stay on screen.
  - **Failed scan:** a red notice with the reason. The Retry button counts down the server's `retry-after`. No empty table is shown.
  - **Failed refresh:** the previous results stay visible, with a notice that the refresh failed.
  - **Complete scan:** no banner, plus a status message for screen readers.
- **Attribution:** directly under the table ("Market and on-chain pool data by CoinGecko and GeckoTerminal").
- **Mobile:** a stacked list instead of the table.

### M4: Token workspace and execution verification (`/app#<mint>`)

**Token identity.** Logo (only when CoinGecko provides one; otherwise a monogram), symbol and name, RWA and token-program tags, a copyable mint, the CoinGecko price, and when the pools were loaded.

**Summary.** Pools listed, quotable pairs, total liquidity, 24h volume, and the observed gap.

**1 · Compare pools.** One row per pool:
- DEX, pair, address (copy button and GeckoTerminal link).
- Price, with its difference from the median.
- Liquidity, 24h volume and trades in the last hour.
- Last trade: fresh, stale, unavailable, or not checked.
- Quote status: Quotable, Not USDC-paired, DEX not quotable, Outlier, and so on.
- Buy and Sell buttons.

A "Why do pool prices differ?" explainer and the GeckoTerminal/CoinGecko attribution sit with the table. Mobile shows pool cards. The default pair prefers fresh pools, then deep ones.

**2 · Verify the trade.** The dark execution panel has four numbered steps: buy pool, sell pool (with Swap), trade size (presets and validation that matches the server rule), and "Quote as" (wallet, or a pasted public address).

- **While quoting:** a progress list with elapsed time. The five stages are requesting the buy quote, verifying the buy pool, requesting the sell quote, verifying the sell pool, and calculating the result.
- **Stage outcomes:** each stage is resolved from the server's response. The UI never shows success before the server confirms it.
- **The result:**
  - An outcome band: Verified positive, Not profitable, or Unverified, each with its reasons in plain language.
  - The flow: You pay → buy leg (exact token output) → sell leg (exact USDC back).
  - A ledger: quoted round trip in USD and bps, estimated network cost, estimated result, and the worst case at the slippage limit.
  - How long the quote stays valid.
- **Amounts and costs:** all amounts are exact BigInt values from the raw integers. Pool fees are described as already included in the quotes; only the network cost is deducted, once.
- **Unverified result:** shows "No result is calculated", never a profit.
- **Technical evidence:** collapsed by default. It lists the state, pool addresses, timestamps, freshness, raw input/token/sell-out amounts, the P&L and network-cost calculation, and for each leg the route hops, AMM keys, share, price impact, minimum out, and the identity probes.
- **Round-trip test:** checks the 3 most liquid pools and shows the results as expandable rows.
- **A stale result is never shown.** A quote stays visible only while its pools and size still match the inputs.

### M5: Risk panel and failure states

The risk panel shows:
- Token program, decimals, supply and the number of extensions.
- Mint and freeze authority (Active or Revoked, with the holder's address).
- Findings with a level (Info, Notice or Attention) and neutral wording: "a capability, not evidence of wrongdoing".
- Every Token-2022 extension, with a plain-language meaning.
- Holder concentration, or an explicit "Unavailable" with the reason.
- The source line "Solana mainnet RPC (mint account)".

Each of these states has its own wording:

| State | What the UI says |
|---|---|
| Stale pool | "stale" / "Pool has no recent trade" |
| Freshness unknown | "Unavailable" / "Pool freshness unavailable… says nothing about the market" |
| No route | "Jupiter found no route through this pool" |
| Wrong AMM | "route did not go through the pool you chose" |
| Not enough liquidity | The reason code's own wording |
| Provider unavailable | "A data provider did not respond correctly" |
| Partial scan | Amber notice, results kept |
| Complete scan | No banner |

A provider outage is never described as a stale market.

### M6: Responsiveness, accessibility and motion

- **Layout:**
  - **Desktop:** the pool table with a sticky execution column, 400 px wide.
  - **Below `xl`:** the sections stack, and a sticky jump bar links to Pools, Verify trade and Token risk.
  - **Mobile:** card layouts. A 390 px viewport has **0 px horizontal overflow**, measured on the landing page, the scanner and the token page.
- **Accessibility:** semantic sections and headings, `aria-sort`, `aria-pressed` on the Buy and Sell buttons, `aria-busy` while data loads, visible focus rings, a label on every input, a status message for screen readers on a complete scan, and attribution as real links.
- **Motion:** page and section fade-in, a staggered row entrance, skeleton shimmer, a spinner while quoting, the expanding Technical evidence, and button press feedback. `prefers-reduced-motion` turns off all of it.

---

## 3. Visual evidence (`artifacts/frontend-redesign/`)

All captures come from headless Microsoft Edge against the local dev server, which was using **live** CoinGecko, Jupiter and Solana RPC. The only exception is the two files whose names start `simulated-`.

| Requested capture | File | Source |
|---|---|---|
| Desktop landing page | `landing-desktop.png` | Real (live preview) |
| Full landing page | `landing-full.png` | Real |
| Desktop market scanner | `scanner-desktop.png` | Real: 15 of 15 tokens, 16 scanned |
| Token detail screen | `token-desktop.png`, `token-full.png`, `pool-table.png` | Real: SPCX, 12 pools, 5 quotable |
| Quote panel with a real available result | `quote-result.png`, `quote-evidence.png` (evidence expanded) | **Real live quote** |
| Negative quote result | `quote-result.png` | **Real, Not profitable**: $250 through Raydium CLMM → Orca Whirlpool, both legs pool-exact, −$0.6971 estimated (−27.8 bps) |
| Unverified / error state | `quote-unverified-provider-outage.png` (+ `-evidence`) | **Real.** Both legs were pool-exact, but CoinGecko's trades request failed, so the result is "freshness unavailable / provider unavailable" and no result is calculated. |
| | `quote-unverified-no-route.png` | **Real.** $100,000 in the thinnest pool: no route, plus a stale pool. |
| Partial scan | `simulated-partial-scan.png` | **SIMULATED** (see below) |
| Failed scan | `simulated-failed-scan.png` | **SIMULATED** (see below) |
| Risk panel | `risk-panel.png` | Real: SPCX Token-2022 mint account |
| Mobile landing page | `mobile-landing.png`, `mobile-landing-full.png` | Real |
| Mobile application | `mobile-scanner.png`, `mobile-token.png`, `mobile-token-full.png` | Real |
| Quote in progress | `quote-waiting.png` | Real |

**How the simulated captures were made.** The browser intercepted the `/api/scan` response and rewrote it, using the backend's own shapes:
- **Partial:** two real token rows removed and marked `rate_limited`, plus a metadata timeout. All the other rows are the real live rows.
- **Failed:** a 503 response with `upstream_rate_limited` and `retry-after: 10`.

This was the only way to capture those states on demand. A real partial scan also happened during development: 14 of 16 tokens, 2 CoinGecko timeouts. The landing page's live preview showed it as "Live, partial".

**Not available:** a Verified positive capture. No live pairing produced a positive round trip during testing, and inventing one would break the no-fabrication rule. The positive outcome is designed and is described on the landing page. In the app, it can only appear when the server returns `verified_positive`.

The Not profitable figures in `quote-evidence.png` reconcile exactly:

| Step | Raw amount |
|---|---|
| Buy leg | 250,000,000 USDC in → 1,709,553 SPCX out |
| Sell leg | the same 1,709,553 SPCX in → 249,304,170 USDC out |
| Quoted P&L | 249,304,170 − 250,000,000 = −695,830 (−$0.6958, −27.8 bps) |
| Network cost | 23,322 lamports = 1,310 USDC (at SOL $56.14) |
| Net P&L | −695,830 − 1,310 = −697,140 (−$0.6971) |

Pool fees are inside the quoted outputs and are not deducted again.

`log-*.txt` in the same folder are the browser-driver logs. They contain step names and outcomes only.

---

## 4. Verification

All checks were run from Windows PowerShell in `C:\projects\poolspread`.

| Check | Result |
|---|---|
| `npx vitest run` (offline) | **137 passed, 4 skipped** (the live-only tests), 0 failed |
| `npx tsc --noEmit` | exit 0 |
| `npx eslint .` | exit 0 |
| `npx next build` | exit 0. `/` and `/app` are static, and the 5 API routes are dynamic. |

Browser checks (headless Edge driven over the DevTools protocol, live services):
- The landing page loads with the live preview.
- The scanner settles with real data.
- `/#SPCX…` forwards to `/app#SPCX…`.
- The token page, pools and risk panel load.
- Back and Forward move between the scanner and a token.
- A live quote with a pasted public address produced Not profitable on one run and Unverified (provider outage) on another, both shown correctly.
- Mobile at 390 px has 0 px horizontal overflow.

I did not run the backend's live test suite in this stage, and nothing here claims it passed.

### Fixed during visual review

- The pool table was cramped and the Sell button clipped. It now has 7 columns and a 400 px execution column.
- The Swap button overlapped a select. It now sits on its own divider row.
- The size presets and the action buttons wrapped. They are now a grid and stacked full-width buttons.
- The flow labels truncated the DEX name. They now wrap.
- The mobile header was crowded by the wallet button. On phones the wallet button now appears in step 4 of the panel.
- The mobile summary left an empty cell.
- A token logo that loaded slowly showed as an empty circle. The monogram now stays until the image has loaded.
- A failed scan showed an empty "Scanning…" table under the failure notice. The table is now hidden.

---

## 5. Acceptance criteria: self-assessment (for the product owner to confirm)

| # | Criterion | Status |
|---|---|---|
| 1 | Professional public landing page | Implemented: `/` |
| 2 | Working landing → app transition | Implemented: the CTAs and "Open app" go to `/app` |
| 3 | Clear market scanner | Implemented |
| 4 | Usable token workspace | Implemented |
| 5 | Understandable two-leg quote experience | Implemented: staged progress, flow, ledger |
| 6 | Clear positive, negative and unverified outcomes | Not profitable and Unverified verified live. Positive is implemented but could not be observed live. |
| 7 | Visible partial-scan and provider-failure states | Implemented. The scan states were verified by simulation; a provider failure during a quote was observed live. |
| 8 | Accurate token-risk presentation | Implemented, with neutral wording |
| 9 | Attribution next to the data tables | Under the scanner table, under the pool table, in the risk source line, and in the footers |
| 10 | No fabricated market data | No invented values; missing data says "Unavailable" or "–" |
| 11 | Backend contracts and security preserved | No backend changes; security tests pass |
| 12 | Working navigation and deep links | Verified: reload, shared link, legacy forward, Back/Forward |
| 13 | Desktop and mobile responsiveness | Verified at 1440 px and 390 px. Tablet relies on the `md`/`lg` breakpoints and was not captured separately. |
| 14 | No broken buttons or placeholder interactions | No placeholders found. The wallet-connect flow itself was not exercised (see §6). |

---

## 6. Decisions for the product owner

1. **Quoting with a pasted public address.** This is a new behaviour. Besides "Select Wallet", step 4 accepts any Solana public address as the quote taker. It is read-only: the address is sent to the existing `taker` field and nothing is signed. It lets visitors test without a wallet. **Keep it or remove it?**
2. **Default pair selection.** The initial buy/sell pair now prefers pools with fresh trades, then deeper liquidity. Before, it used the most liquid pools only, and those were sometimes stale. **Confirm.**
3. **No visible positive example.** The landing page describes "Verified positive" in words only and never shows a positive figure. **Confirm this is the intended tone.**

## 7. Known limitations

- **Wallet connection was not tested.** The wallet-connected flow could not be exercised in a headless browser, which has no wallet extension. The same `taker` path was tested with a pasted address. Please try it with your wallet.
- **CoinGecko was slow and unreliable during testing.** Scans took 20–54 s, with occasional timeouts and one 502. The UI showed these as partial or unavailable, as designed, but first loads can be slow.
- **Holder concentration shows "Unavailable" on the public Solana RPC.** The public endpoint rejects the largest-accounts request. A private `SOLANA_RPC_URL` enables it.
- **The "N" badge is development-only.** The badge in the bottom-left corner of the captures is the Next.js dev indicator and does not appear in production builds.
- **Tablet was not captured.** The layouts adapt at the `md`/`lg`/`xl` breakpoints, but there are no tablet captures.
- **Release conditions are unchanged.** The release conditions from `BACKEND_ACCEPTANCE_REPORT.md` §10 still apply: the host choice, a private RPC plus Jupiter key, a live re-run, and confirming the real-IP header on Vercel.

**Nothing was committed, pushed or deployed.**
