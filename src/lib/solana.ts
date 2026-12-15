import { Connection, PublicKey } from "@solana/web3.js";
import {
  ExtensionType, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getDefaultAccountState, getExtensionTypes, getMintCloseAuthority,
  getPausableConfig, getPermanentDelegate, getScaledUiAmountConfig, getTransferFeeConfig, getTransferHook, unpackMint,
  getInterestBearingMintConfigState, type Mint,
} from "@solana/spl-token";
import { cached } from "./cache";
import { readEnv } from "./env";

export type FindingLevel = "info" | "notice" | "attention";
export interface Finding { id: string; level: FindingLevel; title: string; detail: string }
export interface HolderRow { address: string; amountRaw: string; pctOfSupplyBps: number; programControlled: boolean | null }
export interface Holders { top1Bps: number; top5Bps: number; top10Bps: number; rows: HolderRow[]; note: string }
export interface MintReport {
  mint: string;
  program: "spl-token" | "token-2022";
  decimals: number;
  supplyRaw: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: string[];
  findings: Finding[];
  holders: Holders | null;
  holdersUnavailable: string | null;
}

const ISSUER_NOTE = "Issuer-controlled permissions are common for regulated and tokenized assets. They are not evidence of misconduct, but they mean holders depend on the issuer.";

const key = (k: PublicKey | null | undefined) => (k && !k.equals(PublicKey.default) ? k.toBase58() : null);

/** Pure: raw account data -> report (no network). */
export function parseMint(mintAddress: string, owner: string, data: Buffer): Omit<MintReport, "holders" | "holdersUnavailable"> {
  const programId = owner === TOKEN_2022_PROGRAM_ID.toBase58() ? TOKEN_2022_PROGRAM_ID : owner === TOKEN_PROGRAM_ID.toBase58() ? TOKEN_PROGRAM_ID : null;
  if (!programId) throw new Error("account is not an SPL Token or Token-2022 mint");
  let mint: Mint;
  try {
    mint = unpackMint(new PublicKey(mintAddress), { data, owner: programId, executable: false, lamports: 0 }, programId);
  } catch {
    // e.g. a token ACCOUNT or other program-owned data: spl-token throws errors with empty messages
    throw new Error("account is not an SPL Token or Token-2022 mint");
  }
  const t22 = programId.equals(TOKEN_2022_PROGRAM_ID);
  const exts = t22 ? getExtensionTypes(mint.tlvData).map((t) => ExtensionType[t] ?? `Unknown(${t})`) : [];
  const mintAuthority = key(mint.mintAuthority), freezeAuthority = key(mint.freezeAuthority);
  const f: Finding[] = [];

  f.push(mintAuthority
    ? { id: "mint_authority", level: "notice", title: "Mint authority is set", detail: `${mintAuthority} can create new supply. ${ISSUER_NOTE}` }
    : { id: "mint_authority", level: "info", title: "No mint authority", detail: "Supply is fixed: no account can mint more." });
  f.push(freezeAuthority
    ? { id: "freeze_authority", level: "notice", title: "Freeze authority is set", detail: `${freezeAuthority} can freeze individual token accounts. ${ISSUER_NOTE}` }
    : { id: "freeze_authority", level: "info", title: "No freeze authority", detail: "No account can freeze holder balances." });

  if (t22) {
    const pd = getPermanentDelegate(mint);
    if (pd && key(pd.delegate)) f.push({ id: "permanent_delegate", level: "attention", title: "Permanent delegate", detail: `${pd.delegate.toBase58()} can transfer or burn tokens from any holder account. Typical for regulated assets; verify who controls it. ${ISSUER_NOTE}` });
    const hook = getTransferHook(mint);
    if (hook && !key(hook.programId)) f.push({ id: "transfer_hook", level: "info", title: "Transfer hook extension present, no program set", detail: "The mint supports a transfer hook but none is configured now. An authority may be able to set one later." });
    if (hook && key(hook.programId)) f.push({ id: "transfer_hook", level: "attention", title: "Transfer hook", detail: `Every transfer invokes program ${hook.programId.toBase58()} (hook authority ${key(hook.authority) ?? "none"}). Swaps may need extra accounts or can be restricted by that program.` });
    const das = getDefaultAccountState(mint);
    if (das && das.state === 2) f.push({ id: "default_frozen", level: "attention", title: "New token accounts start frozen", detail: "Holders must be thawed by the freeze authority before they can transact. Typical for allow-listed assets." });
    const pa = getPausableConfig(mint);
    if (pa) f.push({ id: "pausable", level: pa.paused ? "attention" : "notice", title: pa.paused ? "Token is PAUSED" : "Token is pausable", detail: `${key(pa.authority) ?? "an authority"} can pause all transfers${pa.paused ? "; it is paused right now" : ""}. ${ISSUER_NOTE}` });
    const tf = getTransferFeeConfig(mint);
    if (tf) {
      const bps = tf.newerTransferFee.transferFeeBasisPoints;
      f.push({ id: "transfer_fee", level: bps > 0 ? "attention" : "notice", title: `Transfer fee ${bps / 100}%`, detail: `Token-level fee withheld on every transfer (max ${tf.newerTransferFee.maximumFee} raw). It reduces what a swap delivers and is NOT in pool-fee figures.` });
    }
    const mc = getMintCloseAuthority(mint);
    if (mc && key(mc.closeAuthority)) f.push({ id: "close_authority", level: "notice", title: "Mint close authority", detail: `${mc.closeAuthority.toBase58()} can close the mint if supply is zero.` });
    const sc = getScaledUiAmountConfig(mint);
    if (sc) f.push({ id: "scaled_ui_amount", level: "notice", title: `Scaled UI amount x${sc.multiplier}`, detail: "Displayed balances are scaled by a multiplier set by an authority (e.g. corporate actions). Raw on-chain amounts, which this tool uses, are unchanged." });
    const ib = getInterestBearingMintConfigState(mint);
    if (ib) f.push({ id: "interest_bearing", level: "notice", title: "Interest-bearing display", detail: "UI balances accrue interest by formula; raw amounts are unchanged." });
    if (exts.includes("NonTransferable")) f.push({ id: "non_transferable", level: "attention", title: "Non-transferable", detail: "Tokens cannot be transferred, so they cannot be sold through a pool." });
    if (exts.includes("ConfidentialTransferMint")) f.push({ id: "confidential", level: "info", title: "Confidential transfers enabled", detail: "Holders may keep balances in confidential form." });
  }
  return {
    mint: mintAddress, program: t22 ? "token-2022" : "spl-token", decimals: mint.decimals, supplyRaw: mint.supply.toString(),
    mintAuthority, freezeAuthority, extensions: exts, findings: f,
  };
}

/** Pure: concentration from getTokenLargestAccounts rows (token accounts, not wallets). */
export function holderConcentration(
  largest: { address: string; amount: string }[], supplyRaw: bigint,
  programControlled: Record<string, boolean | null> = {},
): Holders | null {
  if (supplyRaw <= 0n) return null;
  const rows = largest.map((r) => ({ address: r.address, amountRaw: r.amount, amt: BigInt(r.amount) })).sort((a, b) => (a.amt < b.amt ? 1 : -1));
  const bps = (n: number) => Number((rows.slice(0, n).reduce((s, r) => s + r.amt, 0n) * 10000n) / supplyRaw);
  return {
    top1Bps: bps(1), top5Bps: bps(5), top10Bps: bps(10),
    rows: rows.slice(0, 10).map((r) => ({ address: r.address, amountRaw: r.amountRaw, pctOfSupplyBps: Number((r.amt * 10000n) / supplyRaw), programControlled: programControlled[r.address] ?? null })),
    note: "Largest token ACCOUNTS, not people. Pool vaults, custodians and exchanges hold large balances; program-controlled accounts are marked where detectable.",
  };
}

export const inspectMint = (mintAddress: string, conn?: Connection) =>
  cached(`sol:mint:${mintAddress}`, 300_000, async (): Promise<MintReport> => {
    const c = conn ?? new Connection(readEnv().solanaRpcUrl, "confirmed");
    const pk = new PublicKey(mintAddress);
    const acc = await c.getAccountInfo(pk);
    if (!acc) throw new Error("mint account not found");
    const base = parseMint(mintAddress, acc.owner.toBase58(), Buffer.from(acc.data));
    let holders: Holders | null = null, unavailable: string | null = null;
    try {
      const largest = await c.getTokenLargestAccounts(pk);
      const rows = largest.value.map((v) => ({ address: v.address.toBase58(), amount: v.amount }));
      const pc: Record<string, boolean | null> = {};
      try {
        const owners = await c.getMultipleParsedAccounts(largest.value.slice(0, 10).map((v) => v.address));
        owners.value.forEach((a, i) => {
          const data = a?.data as { parsed?: { info?: { owner?: string } } } | undefined;
          const o = data?.parsed?.info?.owner;
          pc[largest.value[i].address.toBase58()] = o ? !PublicKey.isOnCurve(new PublicKey(o).toBytes()) : null;
        });
      } catch { /* leave null */ }
      holders = holderConcentration(rows, BigInt(base.supplyRaw), pc);
    } catch (e) {
      unavailable = /429|too many/i.test(String(e))
        ? "RPC rate-limited getTokenLargestAccounts. Set SOLANA_RPC_URL to a private RPC for holder data."
        : "holder data unavailable from the configured RPC";
    }
    return { ...base, holders, holdersUnavailable: unavailable };
  });
