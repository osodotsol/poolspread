# PoolSpread: 60-90 second demo script

Record the live site (https://poolspread-production.up.railway.app) at 1440x900, browser zoom 100%. Do the dry run once first so CoinGecko and Jupiter caches are warm. Use a **public address** for the quote (or a wallet, if you have one); never show a seed phrase or key. Say only what the screen shows: no profit claims.

| Time | Screen | Say | Do |
|---|---|---|---|
| 0:00-0:10 | Landing hero | "A price gap isn't a trade. PoolSpread compares Solana liquidity pools and checks what you could actually receive, using live quotes." | Show the headline and the live scan card (real tokens, logos, pool counts, gaps). |
| 0:10-0:22 | Landing: hover a row in the live scan, click **Explore the scanner** | "This is a live scan of tokenized assets from CoinGecko. The gap column is only an observation of last-trade prices." | Hover SPCX, then click the button. |
| 0:22-0:35 | `/app` scanner | "Tokens that trade in more than one pool. Filter, sort, and switch between tokenized assets and most traded. Data refreshes on its own while the tab is visible." | Point at logos, pools column (listed / comparable), gap, liquidity; type in search or sort once. Click **SPCX**. |
| 0:35-0:50 | Token workspace | "Every pool for this token: price against the median, liquidity, last trade, and whether Jupiter can quote it. Only USDC-paired, quotable pools can be verified." | Scroll the pool table; click **Buy** on one quotable pool and **Sell** on another (the BUY LEG / SELL LEG tags appear). |
| 0:50-1:10 | Execution panel | "Now the real test: a live Jupiter quote for both legs at $250, using the exact tokens the first leg returns, with proof that each route goes through the chosen pool." | Choose "use a public address", paste it, press **Get live quotes**; let the progress stages run. |
| 1:10-1:25 | Outcome card | "The outcome here is *not profitable*: the round trip returns less than it costs. PoolSpread says so plainly. The three outcomes are verified positive, not profitable, and unverified." | Show the YOU PAY / BUY LEG / SELL LEG strip, the estimated result and the quote-valid timer; open **Technical evidence** for a second. |
| 1:25-1:30 | Token risk panel / close | "And the token's own permissions, read from the mint. Quotes only: nothing is signed or executed." | Scroll to the risk panel; end on the landing URL. |

Tips: if the result is `unverified` (a stale pool), say why and pick two pools that show a green "last trade" age. If a quote fails because of Jupiter's keyless 0.5 RPS limit, wait a few seconds and retry rather than cutting. Do not claim a verified positive result: none has been observed live.
