import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { isMint } from "../coingecko";
import { toRaw } from "../money";
import { MAX_SIZE_USDC, MIN_SIZE_USDC } from "../quoteService";
import { USDC_DECIMALS } from "../types";

/** base58 syntax AND decodes to exactly 32 bytes (the regex alone accepts e.g. 44 x "1"). */
const isPubkey = (s: string) => { try { return isMint(s) && new PublicKey(s).toBytes().length === 32; } catch { return false; } };
const mint = z.string().refine(isPubkey, "invalid address");
const pubkey = z.string().refine(isPubkey, "invalid public key");
const sizeUsd = z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, "invalid size").transform((s) => toRaw(s, USDC_DECIMALS))
  .refine((r) => r >= MIN_SIZE_USDC && r <= MAX_SIZE_USDC, "size out of range ($10 - $100,000)");

export const QuoteBody = z.object({ mint, buyPool: mint, sellPool: mint, sizeUsd, taker: pubkey }).strict();
export const CompareBody = z.object({ mint, pools: z.array(mint).min(1).max(3), sizeUsd, taker: pubkey }).strict();
export const ScanQuery = z.object({ mode: z.enum(["top", "rwa"]).default("top"), limit: z.coerce.number().int().min(4).max(30).default(16) });
export const MintParam = mint;
