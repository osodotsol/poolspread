# PoolSpread – Frontend Redesign Plan (M1)

Direction: **Split-tone precision desk** (approved). Light, calm intelligence surfaces; one dark execution surface where a trade is verified.
Promise: **Know the price. Verify the trade.**

## 1. What exists today (inspected)

Single route `/`, a two-pane terminal: `Terminal` (hash selection), `Scanner` (RWA / top list), `TokenDetail` (pool table + `Risk`), `QuotePanel` (wallet, buy/sell, size, quote, round trip), `Badges`, `Providers` (wallet adapter). Defects carried in from `FRONTEND_INSPECTION_REPORT.md`: partial/failed scans invisible (I1–I2, I5), unknown freshness shown as "n/a" (I3), attribution only in footer (V2), mobile scanner clipped (V1), hash navigation breaks after first click (F1), stale quote result stays after inputs change (F2), no way to open a pasted mint (F3), flagged pools selectable without warning (F4), "CG gap" reads like profit (V6), token amounts formatted with `decimals = 0` when metadata is missing.

## 2. Information architecture

| Route | Experience | Purpose |
|---|---|---|
| `/` | Public landing page | Explain the problem and the four questions, show the real product, lead into the app |
| `/app` | Market scanner | Find tokens with competing pools |
| `/app#<mint>` | Token intelligence workspace | Pools → verify trade → token risk |
| `/#<mint>` (legacy) | Forwarded | `beforeInteractive` inline script in the root layout replaces it with `/app#<mint>` before hydration |

Navigation inside `/app` is hash-based with real history (`location.hash = mint`): Back/Forward and reloads work; the hash is the single source of truth (fixes F1). Scan results are kept per mode while moving between scanner and token, so returning is instant.

## 3. Screens

**Landing** — header (How it works · Features · Market scanner · FAQ · Open app), hero with live product preview (real `/api/scan` rows; if unavailable it says so, no placeholder numbers), problem, how it works (Discover · Compare · Verify · Decide), product showcase (scanner + execution flow diagram without numbers), three outcomes, pool intelligence, token risk context, trust and limitations, FAQ, final CTA, footer with CoinGecko / GeckoTerminal / Jupiter attribution.

**Scanner** — mode segment (Tokenized assets / Most traded), search (symbol, name, mint; a full mint not in the list offers "Analyze this mint"), filters (comparable pools only, minimum liquidity), sortable columns, result count, "updated Xs ago", refresh, scan status banner (complete is quiet; partial shows counts + plain reasons + retry and keeps rows; failed shows reason + retry honouring `retry-after`). Columns: Token · Pool median price · Pools (listed / comparable) · Observed price gap (neutral colour, "not a tradeable profit") · Liquidity · Volume 24h · Analyze. Freshness is not part of the scan contract, so the scanner shows scan age only (no invented per-token freshness). Mobile: stacked rows.

**Token workspace** — identity header (logo only if CoinGecko provides `image_url`, symbol, name, mint + copy, CoinGecko price, data age). Two columns on desktop: left = pool comparison + token risk, right = sticky dark execution panel. Stacked on tablet/mobile.
- Pool comparison: DEX, pool (copy, GeckoTerminal link), pair, price, vs median, liquidity, volume, trades 1h, freshness (fresh / stale / unavailable + reason / not checked), quote availability, flags, Buy/Sell pickers. Mobile cards. Attribution line directly under the table. "Why prices differ" explainer.
- Execution verification (dark): 1 buy pool, 2 sell pool, 3 size, 4 quote taker (connect wallet, or paste a public address — only a public key is ever used), 5 get quotes. Stage list (buy quote → buy pool verified → sell quote → sell pool verified → result) resolved **only from the server response**; while waiting it shows one honest "waiting for Jupiter" state with elapsed time. Results clear when any input changes (fixes F2). Flagged pools warn before quoting (F4).
- Outcome card: Verified positive / Not profitable / Unverified, with reasons in plain language. Unverified never shows a profit figure. Flow: USDC in → token out (buy, pool identity) → exact same token amount sold → USDC back (sell, pool identity). Ledger: quoted round trip (fees inside quotes) − estimated network cost = estimated result, bps, worst case at slippage floor, quote expiry countdown + re-quote.
- Technical evidence (collapsed `<details>`): pools, AMM keys, route hops, raw amounts, min-out, price impact, probe attempts, timestamps, reason codes, network-cost assumptions, disclosures.
- Round-trip test (existing compare feature) kept as a secondary action.
- Token risk: program, decimals, supply, mint/freeze authority (active/revoked, plain meaning), findings by level, Token-2022 extensions with plain explanations, holder concentration or "unavailable" in user language; source line "Solana mainnet RPC".

## 4. Design system

Tokens (refined from the brief): canvas `#F5F6F4`, surface `#FFFFFF`, ink `#18211F`, muted `#65716D`, line `#DFE5E1`, exec `#122421` (+ `#183029` raised, `#2A423C` line, `#E7EFEC` ink, `#9DB3AC` muted), accent `#167A6B`, accent-soft `#D9F0E9`, positive `#0F7B4F`, warning `#9A5B00` on `#FBEFD9`, negative `#B42318` on `#FDE8E6`. Geist Sans UI, Geist Mono for values/addresses, `tabular-nums` everywhere numeric.
Primitives (`src/components/ui.tsx`): Button, Tag, Notice, Skeleton, Stat, Segmented, Address (copy), TokenAvatar, Info tooltip, SectionTitle. Brand mark: two offset bars (price vs. execution).

Motion: 200–350 ms fade/rise on view change and result reveal, skeleton shimmer, staggered stage reveal, `<details>` expansion, button press feedback. All disabled under `prefers-reduced-motion`. No animation library.

Accessibility: semantic landmarks, real `<table>` with `scope`, `aria-sort`, `aria-live` for scan and quote status, visible focus rings, ≥12 px text for data, WCAG AA contrast on both surfaces.

## 5. Boundaries

No backend module, API route, or financial calculation changes. Client code imports only types from server modules (enforced by `tests/security.test.ts`). No new packages. No signing/sending code. No invented values: every figure comes from an API response; missing values render as "–" or "unavailable".

One new behaviour for product-owner approval: **paste a public address as the quote taker** instead of connecting a wallet. The backend already only uses the public key; this removes the extension requirement for read-only quoting.

## 6. Milestones

M2 landing + routing/forwarding · M3 scanner · M4 token workspace + execution · M5 risk + failure states · M6 responsive, accessibility, motion, evidence captures (`artifacts/frontend-redesign/`), `FRONTEND_REDESIGN_REPORT.md`.
