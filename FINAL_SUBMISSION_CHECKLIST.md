# PoolSpread: final submission checklist

Prepared 2026-12-15, updated about 22:20 UTC. Hackathon: **Long Tail (CoinGecko API x Superteam), Trading & Financial Markets**. Official requirements were read from the listing page; the full mapping is in `GITHUB_DOCUMENTATION_REPORT.md` section 1.

> **Deadline: 2026-12-15 23:59:59 UTC.** Still required from you: public GitHub repo (commit + push), demo video (up to 3 minutes, public link), the submission form (pitch, CoinGecko role, Solana use, team X handles). The listing does not require a licence.

## 1. Confirmed

| Item | Status | Evidence |
|---|---|---|
| Production URL | https://poolspread-production.up.railway.app returns 200 (`/api/health`, `/`, `/app`) | checked 2026-12-15 22:25 |
| Deployed code = working tree | `src/`, `vendor/`, all config files byte-identical to the staging copy that was uploaded. Only `tests/.live-last.json` differs (git-ignored test cache). Docs changed after deploy (README, reports): not part of the running app | `diff -r` / `cmp` |
| TypeScript, ESLint | clean | exit 0 |
| Tests | 175 passed, 4 skipped (live-only); the 4 live tests passed on the last `LIVE=1` run | vitest |
| Production build | clean | `next build` |
| Secrets | the CoinGecko key (read from `.env.local`) appears in **none** of the 219 other project files (sources, reports, logs, artifacts); no `CG-`/`jup_`/private-key patterns; `.env.local`, `.next`, `node_modules`, `tsconfig.tsbuildinfo`, `next-env.d.ts`, `tests/.live-last.json` are git-ignored; `.railway` added to `.gitignore`; the key lives only in `.env.local` and Railway's variables; `.env.example` has empty values | scripted scan |
| Railway config | `railway.json` contains no secrets; variables are set in Railway, not in files | review |
| Personal data | no email or name in repo files; one local Windows path in a report was removed | grep |
| README | production URL, screenshots (captured from the live site), overview, architecture, setup, env vars, deploy, verified vs not verified | `README.md` |
| Screenshots | `artifacts/railway-production/` (landing, scanner, token, risk, phone views, live quote outcome). Files named `*-simulated*` show a **mock wallet**; their quotes are real | files exist |
| Demo script | `DEMO_SCRIPT.md` (90 s, landing -> scanner -> token -> pools -> quote -> outcome -> risk) | written |
| Reports present | `FINAL_RELEASE_READINESS_REPORT.md`, `RELEASE_FIXES_REPORT.md`, `RAILWAY_DEPLOYMENT_REPORT.md`, `BACKEND_ACCEPTANCE_REPORT.md`, `FRONTEND_FINAL_REFINEMENT_REPORT.md`, `DESIGN_REFERENCE_ANALYSIS.md`, plus earlier `FRONTEND_REDESIGN_*`/`FRONTEND_INSPECTION_REPORT.md` | listed |

## 2. License recommendation (decision needed)

**Recommended: MIT** (alternative: Apache-2.0 if the hackathon or you want an explicit patent grant).

- Compatibility: of about 175 production packages, 122 are MIT, 30 Apache-2.0, 11 ISC, 6 BSD/0BSD, 1 CC-BY-4.0 (data in `caniuse-lite`). Two are LGPL: `rpc-websockets` (LGPL-3.0, a transitive dependency of `@solana/web3.js`, used unmodified as a library) and the optional `sharp` libvips binary pulled by Next. Using unmodified LGPL libraries through npm does not impose LGPL on your own code, so MIT/Apache-2.0 is fine. Do **not** pick GPL/AGPL (it would be at odds with the permissive dependency set and with most hackathon judging/reuse terms).
- `vendor/bigint-buffer` is Apache-2.0 (its `package.json` says so); keep it as is.
- Not verified: whether this hackathon mandates a particular license or an OSI-approved one. If the rules name one, use that and tell me.
- Why I did not add the file: the copyright holder line is yours to choose. To add MIT: create `LICENSE` with the standard MIT text, `Copyright (c) 2026 <your legal name or handle>`, and add `"license": "MIT"` to `package.json`. The README's License section points at that file.

## 3. Files to commit

All current changes belong to the project; one commit is fine. `git status` shows 36 entries:

- **Modified:** `.gitignore`, `README.md`, `next.config.ts`, `package.json`, `package-lock.json`, `tsconfig.json`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/page.tsx`
- **Deleted (intentional, unused Create-Next-App assets):** `public/file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`
- **New config:** `.env.example`, `.npmrc`, `railway.json`, `vitest.config.mts`
- **New source/tests:** `src/app/api/`, `src/app/app/`, `src/components/`, `src/lib/`, `src/styles/`, `tests/` (includes recorded fixtures; `tests/.live-last.json` is ignored), `vendor/` (`bigint-buffer`)
- **New docs:** `BACKEND_ACCEPTANCE_REPORT.md`, `DESIGN_REFERENCE_ANALYSIS.md`, `FINAL_RELEASE_READINESS_REPORT.md`, `FINAL_SUBMISSION_CHECKLIST.md`, `FRONTEND_FINAL_REFINEMENT_REPORT.md`, `FRONTEND_INSPECTION_REPORT.md`, `FRONTEND_REDESIGN_PLAN.md`, `FRONTEND_REDESIGN_REPORT.md`, `RAILWAY_DEPLOYMENT_REPORT.md`, `RELEASE_FIXES_REPORT.md`, `DEMO_SCRIPT.md`
- **`artifacts/`:** 31 MB in 7 folders (screenshots plus text logs). The reports link into them, so committing it all keeps the links working. If you prefer a lighter repo, commit only `artifacts/railway-production/` (2.4 MB, used by the README) and `artifacts/release-final/`, and expect broken image links in the older reports.
- **Never commit:** `.env.local` (ignored), `.next/`, `node_modules/`.
- `AGENTS.md` is generated by Next and is unchanged; keep it.

Suggested commands (when you approve): `git add -A && git status` (check that `.env.local` is absent), `git commit`, then push to a **public** repository.

## 4. Remaining tasks (yours)

1. **Blocker for a clean repo:** choose and add the LICENSE (section 2).
2. **Blocker:** confirm the hackathon's requirements (license, public repo, video length, form fields, deadline, required links).
3. Commit and push (not done, as instructed). After pushing, check the repo page for the README images and that no `.env*` file other than `.env.example` is present.
4. Record the demo (`DEMO_SCRIPT.md`) and upload it where the form asks (usually YouTube/Loom, public or unlisted). Do a dry run first.
5. Railway: the account is in its 30-day trial (no card). **Before day 30 (about 2027-01-14) downgrade the workspace to Free** in the dashboard, and look at the Usage page once; do not add a card. If judging runs beyond that date, confirm the service is still up.
6. Optional, not blockers: a real wallet (Phantom/Solflare) and a real phone test, a private `SOLANA_RPC_URL` and a Jupiter key for the risk panel and quotes under load, migrating `railway.json` (deprecated by Railway but valid until 2027-01-01).
7. Open the live URL once more right before submitting; free services can sleep and the first request may take a few seconds.

## 5. Honest statements to keep in the submission text

- Quotes only: nothing is signed, sent or executed; no custody; no profit promise.
- Observed live outcomes were *not profitable* (example: SPCX, $250, estimated result -$0.6188, -24.7 bps) or *unverified*; **no `verified_positive` result has ever been observed live**.
- Wallet connection was tested with a mock Wallet Standard provider (public key only, signing never called), not a real extension.
- Data comes from CoinGecko/GeckoTerminal and Jupiter; token prices and gaps are last-trade observations.

## 6. Readiness

**Technically ready to submit.** Remaining blockers are decisions and actions only you can do: the license, confirming the hackathon's rules, commit/push, and the demo video.
