# PoolSpread: design reference analysis

Direction: **Split-tone Precision Desk** (approved). These references refine it; they do not replace it.
Nothing was copied from them: no layouts, assets, brand names or text.

## 1. Reference inventory

| # | Reference | What it does well | What we took from it | What we left out |
|---|---|---|---|---|
| R1 | Light "chip architecture" site (first polish round) | Calm light canvas, technical diagrams, a lot of air on a grid, thin rules | Light sections on `#F5F6F4` with hairline rules; a "spec sheet" feel for the data sources | Large decorative illustrations |
| R2 | Dark "Nexus" hero (first round; named the hero inspiration) | Dark hero with a faint grid, one bright accent, the product UI as the hero visual | Dark `#122421` hero with `.ps-grid-dark`, one teal-bright accent, the live scanner as the hero visual | Glow orbs, floating 3D objects |
| R3 | Dark "Stocks & gold, open 24/7" cards | **Serif display heading with an italic accent phrase**; mono letter-spaced labels; a status pill ("open 24/7"); "Powered by CoinGecko API" credit; real asset logos | Serif display font (Instrument Serif) with italic accent words on every section heading; mono eyebrows; the hero status strip; the CoinGecko credit; logos on every token row | Sparkline cards (we have no price-history data, and inventing a sparkline would be a fabrication) |
| R4 | Dense DEX-screener-style token table | Logos with small badges, a compact filter toolbar, many numeric columns aligned to the right, an inline per-row micro-chart | Logos in the scanner, a right-aligned tabular-number table, and an inline "Pool prices" strip per row (**real data**: the last-trade price of every comparable pool, not a time series) | Buy/sell pressure bars, timeframe tabs, pagination (not our product) |
| R5 | Dark "Top Firms" table | Pill filter controls, sortable headers, restrained row hover | Filter chips with "Clear all" and a quiet row-hover edge (built in the previous round, kept) | Strikethrough promo prices |
| R6 | "Safety" editorial split | **Label with a rule line → serif heading with an italic phrase on the left; numbered 01–04 rows with hairline dividers on the right**; no boxes | The section system for the landing page: `Eyebrow` (mono label + rule) and `Display` (serif + italic), then numbered hairline lists for Problem, Trust/limits and FAQ | – |
| R7 | **Our own Outcomes cards** (user: "robotic") | Shows what *not* to do: three identical tinted boxes with icon, title and paragraph, read as template output | Replaced by a **verdict ledger**: three columns split by hairlines, each with a number, a serif verdict in its semantic colour, the condition, and "Always attached" | Coloured background boxes per outcome |

## 2. Why the old sections looked generated

| Section (before) | Problem | Reference applied | Now |
|---|---|---|---|
| Hero | A sans headline and a generic layout | R2, R3 | Serif headline with an italic accent; the live scan as the visual; a real status strip under it |
| Problem | Three equal cards | R6 | Split: a sticky heading on the left, numbered hairline rows on the right |
| How it works | Fine (sticky tour), but its panels were text-heavy | R4 | Panels use the live data: logos, the pool-price strip, the comparison table |
| Outcomes | Three tinted cards (R7) | R6, R3 | A verdict ledger with a serif verdict in its semantic colour |
| Pool intelligence | Four feature cards | R4 | A spec table (Signal / What it tells you / How the app shows it) using the app's real chips |
| Token risk | A card grid on dark | R2 | Dark split with a hairline 2×2 grid, no boxes inside boxes |
| Trust | A bulleted list | R1, R6 | A spec sheet of sources plus numbered limits |
| FAQ | A standard accordion | R6 | Numbered hairline accordion, paired with a split heading |
| Final CTA | A rounded box | R2 | A full-bleed dark band |

Variety comes from **composition** (split, full-bleed, table, ledger, sticky tour), not from new colours or fonts.
Every section uses the same eyebrow, display, spacing (`py-16 sm:py-20`) and container (`max-w-6xl px-5`).

## 3. Application (/app)

Only R4 and R5 apply here. Users read the app as a tool, so it keeps the sans UI type. The serif is reserved for landing-page display headings.
- **Scanner:** logos, the inline "Pool prices" strip, filter chips, and the Most Traded fallback banner.
- **Token workspace:** header logo; gap computed from the pools on screen.
- **Execution panel:** semantic colours as below.

## 4. Colour system (one token set in `src/app/globals.css`)

The approved base is unchanged: canvas `#F5F6F4`, surface `#FFFFFF`, ink `#18211F`, muted `#65716D`, line `#DFE5E1`, exec `#122421`, accent `#167A6B`, soft `#D9F0E9`.

Each semantic role has its own token, with light and dark variants.

| Role | Used for | Light | On dark |
|---|---|---|---|
| `gain` | Verified positive only | `#0f7b4f` | `#8fe8c3` |
| `loss` | Negative **financial** result (Not profitable, negative P&L) | `#b4432f` (rust) | `#f4b4a6` |
| `caution` | Warnings, unverified, stale, partial scans, outlier pools | `#9a5b00` | `#f3d79a` |
| `error` | **Technical** failures (request failed, scan failed, invalid input) | `#b42318` | `#f59a90` |
| `accent` | Brand actions, selection, "Quotable" | `#167A6B` | `#5fd3b8` |
| neutral | Metadata | muted / line | exec-muted |

`loss` (rust) and `error` (red) are separate tokens on purpose: an unprofitable quote is a correct answer, not a failure.
The legacy names `pos`, `warn` and `neg` are aliases of `gain`, `caution` and `error`. `Tag` also has explicit `gain` and `loss` tones, so financial tags never borrow the error colour.
