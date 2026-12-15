import type { TokenGroup, FlaggedPool, FreshnessState, ScanIssue, ScanStatus } from "./discovery";
import type { TwoLegResponse } from "./quoteService";
import type { MintReport } from "./solana";
import type { CoinListStatus, TokenMeta } from "./coingecko";

/** Wire types: bigint fields arrive as decimal strings. */
export type Wire<T> = T extends bigint ? string : T extends (infer U)[] ? Wire<U>[] : T extends object ? { [K in keyof T]: Wire<T[K]> } : T;

export type Attribution = { text: string; links: { coingecko: string; geckoterminal: string } };
export type ScanResponse = { groups: TokenGroup[]; symbols: Record<string, string>; images?: Record<string, string>; scannedTokens: number; mode: string; fetchedAt: number;
  /** complete | partial | failed (failed arrives with a non-2xx status and an `error` code) */
  status: ScanStatus; issues: ScanIssue[]; succeededTokens: number; failedTokens: number; attribution?: Attribution;
  /** rwa scans: age and source of the CoinGecko coin list (metadata) behind the tokenized-asset universe */
  metadata?: { coinList: CoinListStatus } };
/** Body of a failed scan (HTTP 502/503): the same structure plus an `error` code. Older error bodies carry only `error`. */
export type ScanFailureBody = Partial<ScanResponse> & { error?: string };
export type PoolRow = FlaggedPool & { lastTradeMs: number | null; stale: boolean | null; freshness: FreshnessState; freshnessReason: string | null };
export type TokenResponse = { mint: string; meta: TokenMeta | null; /** set when the token metadata/price lookup FAILED (as opposed to CoinGecko having no price) */ metaError?: string | null; pools: PoolRow[]; staleAfterMs: number; fetchedAt: number; attribution?: Attribution };
export type RiskResponse = { report: MintReport };
export type QuoteResponse = Wire<TwoLegResponse> & { disclosures: string[] };
export type CompareResponse = { mint: string; results: QuoteResponse[]; disclosures: string[] };
export type { TokenGroup, ScanIssue, ScanStatus, FreshnessState };
