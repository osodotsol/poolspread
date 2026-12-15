# GitHub documentation report

Date: 2026-12-15 (about 22:20 UTC). Scope: the judge-facing `README.md` for the Long Tail hackathon (CoinGecko API x Superteam), Trading & Financial Markets track. Nothing was committed, pushed or deployed; no product code or financial calculation was changed.

## 1. Official requirements (read from the listing page on 2026-12-15) and README status

Source: https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data (page data fetched directly; the first automated fetch timed out, the second succeeded).

| Requirement (listing wording, shortened) | Status |
|---|---|
| **Deadline: 2026-12-15 23:59:59 UTC** | **Urgent: about 1.5 hours left when this report was written** |
| Link to a live app | Done: https://poolspread-production.up.railway.app (200) |
| A public GitHub repo | **Not done: nothing is committed or pushed yet** |
| Demo video up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link | **Not done.** `DEMO_SCRIPT.md` is ready (90 s). The README has a placeholder in "Links" |
| README with setup steps | Done ("Getting started") |
| `.env.example` with no real keys | Done (all values empty; verified) |
| A short "How Coingecko API is used" section | Done ("How CoinGecko API is used", with every endpoint, cache and source file) |
| A "How Solana is used" section | Done ("How Solana is used") |
| Two to four screenshots or GIFs | Done: exactly 4 embedded images, all captured from production |
| For an existing project, what was built from 1 Dec | Not an existing project: the README states it was built 13 to 15 Dec 2026 (repository created 13 Dec as an empty Create Next App) |
| CoinGecko data attributed wherever it's shown, following the attribution guide | The UI credits CoinGecko/GeckoTerminal with links on the landing scan, scanner and token page. **The attribution guide itself was not read** (its URL was not in the page data); check it against these three placements |
| Never commit API keys | Verified: the key is in none of the project's other files; `.env.local` is git-ignored |
| Form fields: project name and one-line pitch; CoinGecko's role; how Solana is used; team members' X handles; optional feedback | Pitch and both explanations can be copied from the README. **X handles: yours to supply** |
| Licence | The listing does not require one. No `LICENSE` added (owner decision pending) |
| Judging: usefulness, CoinGecko data at work, execution ("a judge can run it from the README"), Solana integration, design and demo; lens: "are the numbers right, and is the risk handled?" | The README is ordered around these: problem and users, CoinGecko section, run instructions with expected test counts, Solana section, screenshots; "What makes PoolSpread different", "Core engineering" and "Verified results" answer the numbers-and-risk lens |

## 2. How the README is organised, and why

| Section | Purpose for judges / developers / traders |
|---|---|
| Opening | The trading problem in plain terms, who it is for, the "quotes only" boundary, links, and a genuine production screenshot. A fact table (track, live URL, build dates, status) answers eligibility questions immediately, including the absence of any live `verified_positive` |
| Experience PoolSpread | A 10-step walkthrough with three columns: what you do, what you see, what the system does (endpoint and rule). Screenshots sit where they explain a step |
| What makes PoolSpread different | Separates displayed price difference, observed gap, executable quote, exact-pool proof and outcome, and states what each does not prove |
| How CoinGecko API is used / How Solana is used | The two sections the listing requires, written as tables of real endpoints and responsibilities traced to source files |
| Architecture | A Mermaid diagram of the actual routes and modules, and the required technology table (responsibility, implementation, verification) |
| Core engineering | Ten mechanisms with the reason and the trade-off for each, each traced to a file and its tests |
| Verified results | Environment-labelled evidence table; local, production API, production UI and mock-wallet results kept apart; "not verified" listed explicitly |
| Getting started, Repository guide | Clone, install, env setup, the exact verification commands with expected counts, deployment summary, and a map of every report |
| Security, limitations and attribution | What it never does, what the risk panel is not, data and quote limits, testing limits, third-party credits, licence status |

The structure follows the reference README's strengths (a strong problem statement, a guided judge experience, a technology table with a verification column, mechanism-level engineering, an environment-labelled results table, honest limits) without copying its sections or wording.

## 3. Accuracy checks performed

- **Code traced:** endpoints and cache windows (`src/lib/coingecko.ts`: `/coins/list`, `/coins/markets` with the 8 categories, `/onchain/networks/solana/{pools, tokens/{mint}/pools, pools/{pool}/trades, tokens/multi}`, `/simple/price`); Jupiter `/build` parameters and queue gap (`src/lib/jupiter.ts`: `dexes`, `dynamicSwap=false`, slippage 50, 2.3 s gap keyless, 8 s success-only cache); exact-pool rules (`poolIdentity.ts`); chaining and expiry anchor (`quoteService.ts`); classification and reasons (`twoLeg.ts`); network-cost formula (`costs.ts`: 5,000 lamports a signature, 400,000 CU assumption); thresholds (`discovery.ts`: $20k, 500 bps, 30 min); rate limits (`handlers.ts`: 120/12/40 a minute, backlog 12); fonts (`layout.tsx`); wallet stylesheet licence (Apache-2.0, from its package).
- **Test counts:** `npx vitest run --reporter=verbose`, grouped by file: 175 passed, 4 skipped, 17 files; per-file counts quoted in the README (metadataCache 16, poolIdentity 7, twoLeg 8, final.test scan-status 13, release deadline 5) match that run. One figure in my first draft (18 scan-status tests) was wrong and corrected to 13.
- **Production re-check before publishing (read-only, no deploy):** `/api/health` 200; tokenized-asset scan `complete` 16/16 with 15 groups and 15 logos, coin list `cached`; Most Traded `complete` 16/16, 6 groups; 6/6 security headers present; no `X-Powered-By`. End-to-end times this time were 8.9 s and 8.7 s from a slow client connection; the README reports both those and the 5.7 s cold / 1.7 s warm figures recorded at deployment, each with its environment.
- **Figures quoted from earlier recorded evidence** (not re-run today): cold scan 5.7 s, warm 1.7 s, restart 5.0 s, live API quote -33.1 bps, rate-limit 143/200, memory 293 MB (`RAILWAY_DEPLOYMENT_REPORT.md`); live tests 4/4 (`RELEASE_FIXES_REPORT.md`); contrast 22 pairs AA (`FINAL_RELEASE_READINESS_REPORT.md`); the 748.2 vs 48.2 bps gap investigation (`tests/gapConsistency.test.ts`); about 45 validation pairings (validation run of 14 Dec, kept outside this repository).
- **Screenshot:** one new screenshot was captured from production for the README, `artifacts/railway-production/quote-outcome-live.png` (real Jupiter quote, mock wallet; captioned as such). No image was edited or simulated.
- **Links:** 26 internal links and anchors resolve; the 4 image paths exist; external URLs answer (live app 200, GeckoTerminal 200, Jupiter 200; coingecko.com returns 403 to command-line clients, which is its bot protection; the page exists in a browser).
- **Rendering:** the README was rendered through GitHub's markdown API: 10 tables, 4 images, the Mermaid block recognised, balanced code fences. The Mermaid diagram itself renders in the browser on github.com and was not visually checked.

## 4. Outstanding before submission (in order, deadline 23:59:59 UTC today)

1. **Make the repository public on GitHub**: commit and push (you asked me not to do this yet). Then replace `<this repository's URL>` in "Getting started" with the real URL.
2. **Record and upload the demo video** (up to 3 minutes, viewable by anyone with the link) and put its link in the README's "Links" section and the form.
3. **Fill the form**: one-line pitch (suggested: "PoolSpread: a price gap isn't a trade. It finds Solana tokens whose pools disagree and checks, with live exact-pool Jupiter quotes, what a round trip would really return."), the CoinGecko and Solana answers (from the README sections), and your team's X handles.
4. Check the CoinGecko attribution guide against the three on-screen credits.
5. Licence: optional for this listing; decide owner and licence (MIT recommended earlier), then add `LICENSE` and update the README's Licence line.
6. The Railway trial: downgrade to Free before about 14 January 2027 so the app stays up through judging (winners are announced 22 December).
