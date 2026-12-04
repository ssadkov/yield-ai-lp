import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Instruction,
} from "@solana/kit";
import { getSetComputeUnitLimitInstruction, getSetComputeUnitPriceInstruction } from "@solana-program/compute-budget";
import { setNativeMintWrappingStrategy } from "@orca-so/whirlpools";
import type { Deps } from "../deps";
import type { KitRpc } from "../solana";
import { HttpError } from "../http";

// Wrap SOL through the user's ATA: the default "keypair" strategy would add a second, server-side
// signer, and the user's wallet must stay the only signer apart from the position mint (SPEC §7).
setNativeMintWrappingStrategy("ata");

export const MAX_TX_BYTES = 1232;

/** Programs a transaction from this server may contain (SPEC §7). The app enforces the same list. */
export const ALLOWED_PROGRAMS = [
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc", // Orca Whirlpool
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", // Associated Token
  "11111111111111111111111111111111", // System
  "ComputeBudget111111111111111111111111111111", // Compute Budget
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", // Memo
] as const;

export interface BuiltTx {
  base64: string;
  bytes: number;
  programs: string[];
  signers: string[];
  label: string;
}

export interface Blockhash {
  blockhash: string;
  lastValidBlockHeight: bigint;
}

export async function latestBlockhash(rpc: KitRpc): Promise<Blockhash> {
  try {
    const { value } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
    return { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight };
  } catch {
    throw new HttpError(502, "Solana RPC unavailable (blockhash)");
  }
}

/** Strip signer objects from account metas; roles stay. Optionally replace addresses. */
export function normaliseInstructions(ixs: readonly Instruction[], replace: Map<string, string> = new Map()): Instruction[] {
  return ixs.map((ix) => ({
    programAddress: ix.programAddress,
    data: ix.data,
    accounts: (ix.accounts ?? []).map((a) => {
      const addr = replace.get(a.address) ?? a.address;
      return { address: address(addr), role: a.role };
    }),
  })) as Instruction[];
}

export function priorityMicroLamports(env: Record<string, string | undefined> = process.env): bigint {
  const n = Number(env.PRIORITY_FEE_MICROLAMPORTS ?? "20000");
  return BigInt(Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 5_000_000) : 20000);
}

/** v0 transaction, fee payer = owner, no lookup tables, compute budget first. Never signed here. */
export function compileTx(params: {
  owner: string;
  instructions: readonly Instruction[];
  blockhash: Blockhash;
  computeUnits: number;
  label: string;
  microLamports?: bigint;
}): BuiltTx {
  const owner = address(params.owner);
  const ixs: Instruction[] = [
    getSetComputeUnitLimitInstruction({ units: params.computeUnits }) as Instruction,
    getSetComputeUnitPriceInstruction({ microLamports: params.microLamports ?? priorityMicroLamports() }) as Instruction,
    ...normaliseInstructions(params.instructions),
  ];
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(owner, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: params.blockhash.blockhash as Parameters<typeof setTransactionMessageLifetimeUsingBlockhash>[0]["blockhash"], lastValidBlockHeight: params.blockhash.lastValidBlockHeight },
        m
      ),
    (m) => appendTransactionMessageInstructions(ixs, m)
  );
  const tx = compileTransaction(msg);
  const bytes = getTransactionEncoder().encode(tx).length;
  const programs = Array.from(new Set(ixs.map((i) => i.programAddress as string)));
  const signers = Object.keys(tx.signatures);
  return { base64: getBase64EncodedWireTransaction(tx), bytes, programs, signers, label: params.label };
}

/** Server-side guard that mirrors the app's check (SPEC §7). Throws on violation. */
export function assertSafe(tx: BuiltTx, owner: string, extraSigners: string[] = []) {
  if (tx.bytes > MAX_TX_BYTES) throw new HttpError(422, `Transaction too large (${tx.bytes} bytes)`);
  for (const p of tx.programs) {
    if (!(ALLOWED_PROGRAMS as readonly string[]).includes(p)) throw new HttpError(500, `Unexpected program ${p}`);
  }
  if (tx.signers[0] !== owner) throw new HttpError(500, "Fee payer must be the owner");
  const allowed = new Set([owner, ...extraSigners]);
  for (const s of tx.signers) if (!allowed.has(s)) throw new HttpError(500, `Unexpected signer ${s}`);
}

export function expiresAt(deps: Deps): string {
  // A blockhash is valid for ~150 blocks (~60–90 s). Be conservative.
  return new Date(deps.now().getTime() + 60_000).toISOString();
}

export function asAddr(v: string): Address {
  return address(v);
}
