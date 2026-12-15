# Data sources: CoinGecko, GeckoTerminal, Jupiter, Solana RPC

## How CoinGecko API is used

CoinGecko is the product's data backbone: every token, pool, price, logo and freshness signal on screen comes from it. All calls go to the CoinGecko Pro API (`https://pro-api.coingecko.com/api/v3`) from the server, with the key in an `x-cg-pro-api-key` header that never reaches the browser.

| Endpoint | Used for | Cache | Source |
|---|---|---|---|
| `/coins/list?include_platform=true` | Maps CoinGecko coin ids to Solana mint addresses (about 20,800 coins, only Solana mints kept) | 24 h last-known-good, single-flight, optional disk copy | `solanaCoinMints` in `src/lib/coingecko.ts` |
| `/coins/markets?category=<cat>&per_page=250` | Tokenized-asset discovery across 8 categories: `xstocks-ecosystem`, `ondo-tokenized-assets`, `tokenized-stock`, `tokenized-gold`, `real-world-assets-rwa`, `tokenized-treasuries`, `tokenized-exchange-traded-funds-etfs`, `tokenized-commodities` | 1 h | `rwaTokensDetailed` |
| `/onchain/networks/solana/pools` | **Most traded** discovery (top pools by 24 h volume, 2 pages) | 60 s | `topPoolsDetailed` |
| `/onchain/networks/solana/tokens/{mint}/pools` | Every pool for a token: DEX, base/quote mints, last-trade price, liquidity, volume, transaction counts | 30 s | `tokenPoolsDetailed`, `tokenPools` |
| `/onchain/networks/solana/pools/{pool}/trades` | Pool freshness (time of the latest trade); a pool with no trade in 30 minutes makes a quote `unverified` | 15 s | `poolLastTrade`, `poolFreshness` |
| `/onchain/networks/solana/tokens/multi/{mints}` | Names, symbols, decimals, CoinGecko ids, **logos** (matched by mint, never by ticker) and the token price | identity 6 h (bounded LRU, 2,000 entries); price 30 s with its own timestamp | `tokenIdentities`, `tokenMetaLive` |
| `/simple/price?ids=solana&vs_currencies=usd` | SOL price for the network-cost estimate | 30 s | `solUsd` |

Two rules keep the data honest. **Metadata caching never extends to market data**: the 24-hour coin list and 6-hour identity cache hold names, mints and logos only, while pools, trades and prices are refetched on their own short windows (tested in `tests/metadataCache.test.ts`). And **a provider failure is never presented as an absence of data**: a failed trades request makes freshness *unknown* rather than *stale*, and a failed price lookup is reported as a failure rather than as "no price" (`tests/final.test.ts`).

CoinGecko is credited wherever its data appears: "Powered by CoinGecko API" on the landing scan, "Market and on-chain pool data by CoinGecko and GeckoTerminal" on the scanner, and "On-chain pool data from GeckoTerminal via the CoinGecko API" on each token page, each linking to the source. The API responses also carry an `attribution` object.

## How Solana is used

| Integration | What it does | Implementation |
|---|---|---|
| **Solana on-chain market data** | The entire product works on Solana pools and SPL / Token-2022 mints, through CoinGecko's `solana` network | `src/lib/coingecko.ts`, `src/lib/discovery.ts` |
| **Jupiter (Solana's swap aggregator)** | Builds the buy and sell quotes against real Solana liquidity, restricted to the chosen DEX, with `dynamicSwap=false` so the venue stays identifiable, for a real taker address | `src/lib/jupiter.ts`, `src/lib/quoteService.ts` |
| **Solana RPC (`@solana/web3.js`, `@solana/spl-token`)** | Reads the mint account: program (SPL Token or Token-2022), decimals, supply, mint and freeze authority, every Token-2022 extension (with plain-language meanings), and holder concentration from `getTokenLargestAccounts` | `src/lib/solana.ts` |
| **Solana wallets (Wallet Standard)** | Connect Phantom, Solflare or any Wallet Standard wallet to quote as your own address. Only `publicKey` is read; the app contains no signing code (a test fails if signing, sending or Blink code appears) | `src/components/Providers.tsx`, `tests/security.test.ts` |
| **Network cost** | Estimated in lamports from Solana's 5,000-lamport base fee per signature plus each quote's priority fee (compute-unit price x an assumed 400,000 CU a leg), converted with CoinGecko's SOL price and rounded up | `src/lib/costs.ts` |

---
