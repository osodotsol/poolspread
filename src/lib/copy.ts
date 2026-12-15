/** Plain-language text for backend codes. Client-safe (no server imports). */
import { USDC_MINT, WSOL_MINT } from "./types";

export const OUTCOME = {
  verified_positive: { label: "Verified positive", tone: "pos" as const,
    lead: "Both legs are pool-exact and the quoted round trip stays positive after the estimated network cost.",
    caveat: "This is a quote, not an execution. The two legs are separate transactions and can fill differently." },
  not_profitable: { label: "Not profitable", tone: "neg" as const,
    lead: "Both quotes are valid and route through the pools you chose, but the round trip returns less than it costs.",
    caveat: "The displayed price difference does not survive pool fees, price impact and network cost at this size." },
  unverified: { label: "Unverified", tone: "warn" as const,
    lead: "PoolSpread could not establish every condition needed to judge this trade, so no result is shown.",
    caveat: "An unverified quote is never presented as profitable." },
};

export const REASON: Record<string, { title: string; detail: string }> = {
  stale_pool: { title: "Pool has no recent trade", detail: "The last trade is older than 30 minutes (or there were none in the trades window), so its price may not reflect the market." },
  freshness_unknown: { title: "Pool freshness unavailable", detail: "The market-data request for recent trades failed. This says nothing about the market; it only means freshness could not be checked." },
  no_route: { title: "No route", detail: "Jupiter found no route through this pool for this trade." },
  insufficient_liquidity: { title: "Not enough liquidity", detail: "The pool cannot fill this size. Try a smaller amount." },
  wrong_amm: { title: "Route not proven to use this pool", detail: "Jupiter's route did not go 100% through the pool you selected, so the quote is not a fair comparison and is rejected." },
  invalid_quote: { title: "Quote failed integrity checks", detail: "Amounts in the quote did not chain or add up exactly." },
  unsupported_quote_asset: { title: "Pool is not paired with USDC", detail: "Only USDC-paired pools can be compared in a USDC round trip." },
  unsupported_dex: { title: "DEX not supported for quotes", detail: "This DEX cannot be targeted through Jupiter's quote API." },
  rate_limited: { title: "Quote service busy", detail: "Jupiter's rate limit was reached. Wait a few seconds and try again." },
  upstream_error: { title: "Provider unavailable", detail: "A data provider (Jupiter, or CoinGecko for the SOL price) did not respond correctly." },
};
export const reason = (code: string) => REASON[code] ?? { title: code.replace(/_/g, " "), detail: "" };

export const LEG_KIND: Record<string, string> = {
  no_route: "No route through this pool", insufficient_liquidity: "Not enough liquidity at this size", invalid_quote: "Quote failed integrity checks",
  rate_limited: "Jupiter rate limit reached", upstream_error: "Jupiter unavailable", skipped: "Not requested (the buy leg failed)",
};

export const API_ERROR: Record<string, string> = {
  rate_limited: "Too many requests from this browser. Wait a minute and try again.",
  poll_paused: "Automatic refresh is paused to protect the shared data quota. Use Refresh to update now.",
  busy: "The quote queue is full. Try again in a few seconds.",
  upstream_rate_limited: "The market-data provider is rate limiting requests. Try again shortly.",
  upstream_error: "A market-data provider is unavailable right now.",
  service_not_configured: "The server's market-data key is not configured.",
  token_not_found: "CoinGecko has no on-chain data for this mint.",
  invalid_mint: "That is not a valid Solana mint address.",
  not_a_token_mint: "That address is not a token mint.",
  pool_not_in_token_group: "That pool is no longer listed for this token. Reload the pools.",
  invalid_request: "The request was rejected as invalid.",
  internal_error: "Something went wrong on the server.",
  network: "Could not reach the PoolSpread server.",
};
export const apiError = (code: string) => API_ERROR[code] ?? `Request failed (${code}).`;

export const ISSUE_CODE: Record<string, string> = {
  rate_limited: "rate limit reached", timeout: "no response in time", upstream_error: "provider error",
  invalid_response: "unexpected data", not_configured: "server key not configured", incomplete_pool_data: "incomplete pool records skipped",
};
export const ISSUE_STAGE: Record<string, string> = {
  discovery: "token discovery", rwa_list: "tokenized-asset lists", pools: "pool lookups", metadata: "token names and symbols",
};

export const FRESHNESS_REASON: Record<string, string> = {
  no_trades_in_window: "No trades in CoinGecko's recent-trades window",
  not_checked: "Not checked: only the 8 most active pools are checked, to save API quota",
  rate_limited: "Unavailable: CoinGecko rate limit", timeout: "Unavailable: CoinGecko did not respond",
  upstream_error: "Unavailable: CoinGecko error", invalid_response: "Unavailable: unexpected data from CoinGecko",
  not_configured: "Unavailable: server key not configured",
};

export const FLAG: Record<string, { label: string; detail: string; tone: "warn" | "neg" | "muted" }> = {
  inactive: { label: "Inactive", detail: "No volume or trades in the last 24 hours.", tone: "warn" },
  low_liquidity: { label: "Low liquidity", detail: "Under $20k of liquidity: small trades can move the price.", tone: "warn" },
  price_outlier: { label: "Price outlier", detail: "Price is more than 5% from the median of the other pools. Often stale or mispriced.", tone: "warn" },
  not_quotable: { label: "Not quotable", detail: "No verified Jupiter route label for this DEX.", tone: "muted" },
  non_usdc_quote: { label: "Not USDC-paired", detail: "Only USDC-paired pools are compared.", tone: "muted" },
};

/** Plain-language meaning of Token-2022 extensions (informational). */
export const EXTENSION: Record<string, string> = {
  TransferFeeConfig: "A fee can be charged on every transfer.",
  PermanentDelegate: "A delegate can move or burn tokens from any holder account.",
  TransferHook: "A program can run custom checks on every transfer.",
  PausableConfig: "Transfers can be paused by an authority.",
  DefaultAccountState: "New token accounts can start frozen.",
  ConfidentialTransferMint: "Balances can be transferred confidentially.",
  ConfidentialTransferFeeConfig: "Fees on confidential transfers are configured.",
  ScaledUiAmountConfig: "Displayed balances can be scaled by a multiplier (for example after a stock split).",
  InterestBearingConfig: "Displayed balances can accrue interest.",
  MetadataPointer: "Points to where the token's name and symbol are stored.",
  TokenMetadata: "Name, symbol and URI are stored on the mint.",
  GroupPointer: "Points to a token group.", GroupMemberPointer: "Points to group membership.",
  MintCloseAuthority: "The mint account can be closed by an authority.",
  NonTransferable: "Tokens cannot be transferred.",
  MemoTransfer: "Transfers into accounts require an accompanying note.",
  CpiGuard: "Restricts certain cross-program actions.",
};

export const quoteSymbol = (mint: string) => (mint === USDC_MINT ? "USDC" : mint === WSOL_MINT ? "SOL" : null);
