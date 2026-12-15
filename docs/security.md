# Security, limitations and attribution

## Security, limitations and attribution

**What PoolSpread will never do.** It never asks for a private key or seed phrase; quoting needs only a public address. It contains no transaction signing, sending or execution code (enforced by a test). It does not custody funds and has no accounts.

**What the risk panel is and is not.** It reports what the mint account allows: authorities, Token-2022 extensions, supply and holder concentration. It is not a security audit of the token, its issuer or its programs, and an active permission is a capability, not evidence of wrongdoing. Holder data may be unavailable when the public RPC rate-limits it; the panel says so.

**Limits of the data and of the quotes.**
- Coverage is limited to what CoinGecko lists for Solana and to DEXes with a Jupiter route label PoolSpread recognises; non-USDC pools are shown but never quoted. It does not cover every Solana token or pool.
- Pool prices are last-trade prices. Only the 8 most active pools of a token are checked for freshness, to conserve API quota; the others show "Not checked".
- Quotes are snapshots valid for about 30 seconds. The two legs would be separate transactions, so price movement, slippage, MEV and failed transactions can change the second leg. Network cost is an estimate (an assumed 400,000 compute units a leg) and excludes tips, MEV and refundable account rent.
- Keyless Jupiter allows 0.5 requests per second shared by all visitors, so quotes queue under load.
- Not investment advice and not a profit forecast.

**Testing limits.** Wallet connection has been tested only with a mock Wallet Standard provider. No physical phone, Firefox or Safari test has been run. The project has had no independent security audit.

**Attribution and third-party material.**
- Market and on-chain data: [CoinGecko API](https://www.coingecko.com/en/api) and [GeckoTerminal](https://www.geckoterminal.com), credited in the interface wherever the data is shown.
- Quotes: [Jupiter](https://jup.ag). Chain data: Solana RPC.
- Token logos are loaded from CoinGecko's image hosts and remain the property of their owners.
- Fonts: Geist, Geist Mono and Instrument Serif (SIL Open Font License), self-hosted through `next/font`.
- `src/styles/wallet-adapter.css` is adapted from `@solana/wallet-adapter-react-ui` (Apache-2.0) with its Google Fonts import removed; `vendor/bigint-buffer` is Apache-2.0.
- npm dependencies keep their own licences.

**Licence.** Not yet chosen. A `LICENSE` file will be added by the repository owner before or with publication.

## Security review summary (backend audit)


- Credentials: only `src/lib/env.ts` reads `process.env`; verified by test and by bundle scan (0 key occurrences). `.env.local` is git-ignored; `.env.example` is blank.
- Errors: fixed public error codes; upstream bodies/URLs/keys never returned (sentinel test + D3 fix).
- Input: all mint/pool/taker fields validated to 32-byte pubkeys (D5); sizes bounded; unknown fields rejected; pools resolved server-side from CoinGecko, so a client cannot inject a DEX label or pool.
- SSRF/injection: user input is only placed in path segments after strict validation, or in query strings via `URLSearchParams`.
- No signing, no `/execute`, no `/order`, no private keys, no cookies (so no CSRF surface).
- Open: items 1–3 and 12 of §4.

See [backend-acceptance.md](backend-acceptance.md) for the full audit record.
