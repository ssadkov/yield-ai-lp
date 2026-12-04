import { address, type Instruction, type TransactionSigner } from "@solana/kit";
import { findAssociatedTokenPda, getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { getTransferCheckedInstruction as getTransferChecked2022, TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import { getAddMemoInstruction } from "@solana-program/memo";
import { WHIRLPOOL_PROGRAM_ID } from "@yield-ai-lp/core";
import type { Deps } from "../deps";
import { feeActive } from "../env";

/** Memo marking every Yield AI fee transfer, so paid fees can be counted from chain (SPEC §8, §9). */
export const FEE_MEMO = "yield-ai-lp:fee:v1";
export const MIN_FEE_USD = 0.01;

export interface FeeToken {
  mint: string;
  symbol: string;
  decimals: number;
  tokenProgram: string;
  /** Trading fees the Orca instructions collect (quoted). */
  collectedRaw: bigint;
  priceUsd: number | null;
}

export interface FeeTransfer {
  mint: string;
  symbol: string;
  amountRaw: string;
  amount: number;
  usd: number | null;
  destination: string;
}

export interface FeeSummary {
  active: boolean;
  bps: number;
  pct: number;
  recipient: string | null;
  transfers: FeeTransfer[];
  skipped: Array<{ mint: string; symbol: string; reason: string }>;
  text: string;
}

/** floor(collected × bps / 10 000) — never more than the quoted fees, which only grow until execution. */
export function feeShare(collectedRaw: bigint, bps: number): bigint {
  if (collectedRaw <= 0n || bps <= 0) return 0n;
  return (collectedRaw * BigInt(bps)) / 10_000n;
}

/**
 * Yield AI fee instructions (SPEC §8): for each token with a non-zero share, transferChecked from
 * the user's ATA to the recipient's existing ATA, then one memo. No recipient or FEE_BPS = 0 → none.
 */
export async function buildFeeInstructions(deps: Deps, owner: TransactionSigner, tokens: FeeToken[]): Promise<{ instructions: Instruction[]; summary: FeeSummary }> {
  const bps = deps.env.feeBps;
  const recipient = deps.env.feeRecipient;
  const base: FeeSummary = { active: false, bps, pct: bps / 100, recipient, transfers: [], skipped: [], text: "No Yield AI fee." };
  if (!feeActive(deps.env) || !recipient) {
    return { instructions: [], summary: { ...base, text: bps > 0 ? "No Yield AI fee (no fee recipient configured)." : "No Yield AI fee." } };
  }
  const plans = await Promise.all(
    tokens.map(async (t) => {
      const programAddress = t.tokenProgram === TOKEN_2022_PROGRAM_ADDRESS ? TOKEN_2022_PROGRAM_ADDRESS : TOKEN_PROGRAM_ADDRESS;
      const [dest] = await findAssociatedTokenPda({ owner: address(recipient), mint: address(t.mint), tokenProgram: programAddress });
      const [src] = await findAssociatedTokenPda({ owner: owner.address, mint: address(t.mint), tokenProgram: programAddress });
      return { t, programAddress, dest, src, share: feeShare(t.collectedRaw, bps) };
    })
  );
  const destAccounts = await deps.reader.getAccounts(plans.map((p) => p.dest));
  const instructions: Instruction[] = [];
  const summary: FeeSummary = { ...base, active: true };
  plans.forEach((p, i) => {
    const { t } = p;
    const amount = Number(p.share) / 10 ** t.decimals;
    const usd = t.priceUsd === null ? null : amount * t.priceUsd;
    if (p.share <= 0n) return summary.skipped.push({ mint: t.mint, symbol: t.symbol, reason: "no fees to share" });
    if (usd === null) return summary.skipped.push({ mint: t.mint, symbol: t.symbol, reason: "no CoinGecko price to value the share" });
    if (usd < MIN_FEE_USD) return summary.skipped.push({ mint: t.mint, symbol: t.symbol, reason: "share worth less than $0.01" });
    const acc = destAccounts[i];
    if (!acc || acc.owner !== p.programAddress) {
      return summary.skipped.push({ mint: t.mint, symbol: t.symbol, reason: "Yield AI has no token account for this token (you never pay its rent)" });
    }
    const args = { source: p.src, mint: address(t.mint), destination: p.dest, authority: owner, amount: p.share, decimals: t.decimals };
    instructions.push(
      (p.programAddress === TOKEN_2022_PROGRAM_ADDRESS ? getTransferChecked2022(args) : getTransferCheckedInstruction(args)) as Instruction
    );
    summary.transfers.push({ mint: t.mint, symbol: t.symbol, amountRaw: p.share.toString(), amount, usd, destination: p.dest });
  });
  if (instructions.length > 0) instructions.push(getAddMemoInstruction({ memo: FEE_MEMO }) as Instruction);
  const parts = summary.transfers.map((x) => `${x.amount.toLocaleString("en-US", { maximumSignificantDigits: 6 })} ${x.symbol}`);
  summary.text = parts.length
    ? `Yield AI fee: ${parts.join(" + ")} (${summary.pct} % of the fees you claim) — this pays for your AI assistant.`
    : `No Yield AI fee this time (${summary.skipped.map((s) => `${s.symbol}: ${s.reason}`).join("; ")}).`;
  return { instructions, summary };
}

/**
 * Put the fee instructions right after the last Orca instruction, before any token-account
 * cleanup (e.g. closing a temporary wSOL ATA) so the collected tokens are still there.
 */
export function insertAfterLastWhirlpoolIx(ixs: readonly Instruction[], extra: readonly Instruction[]): Instruction[] {
  if (extra.length === 0) return [...ixs];
  let last = -1;
  ixs.forEach((ix, i) => {
    if (ix.programAddress === WHIRLPOOL_PROGRAM_ID) last = i;
  });
  const at = last + 1;
  return [...ixs.slice(0, at), ...extra, ...ixs.slice(at)];
}
