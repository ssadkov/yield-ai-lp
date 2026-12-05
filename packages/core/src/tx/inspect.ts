/**
 * Dependency-free Solana wire-transaction parser and the SPEC §7 safety check. Used by the server's
 * tests and by the app before it asks the wallet to sign. Pure functions, no I/O.
 */
import { base58Encode } from "../chain/base58";

export const MAX_TX_BYTES = 1232;

export const PROGRAMS = {
  whirlpool: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  token: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  token2022: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ata: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  system: "11111111111111111111111111111111",
  computeBudget: "ComputeBudget111111111111111111111111111111",
  memo: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
} as const;

export const DEFAULT_ALLOWED_PROGRAMS: string[] = Object.values(PROGRAMS);

/**
 * Orca Whirlpool instructions a transaction from our server may contain (Anchor discriminators,
 * checked against @orca-so/whirlpools-client in server/test/tx-allowlist.test.ts). Anything else,
 * e.g. lock_position (permanent lock), transfer_locked_position, reset_position_range or any
 * admin/config instruction, is refused even when it only touches the user's own position.
 */
export const ORCA_ALLOWED_IX: Record<string, string> = {
  "9ae6fa0decd14bdf": "update_fees_and_rewards",
  a498cf631eba13b6: "collect_fees",
  cf755fbfe5b4e20f: "collect_fees_v2",
  "4605845756ebb122": "collect_reward",
  b16b25b4a01331d1: "collect_reward_v2",
  a026d06f685b2c01: "decrease_liquidity",
  "3a7fbc3e4f52c460": "decrease_liquidity_v2",
  "2e9cf3760dcdfbb2": "increase_liquidity",
  "851d59df45eeb00a": "increase_liquidity_v2",
  effb097cd2c6352b: "increase_liquidity_by_token_amounts_v2",
  "87802f4d0f98f031": "open_position",
  f21d86303a6e0e3c: "open_position_with_metadata",
  d42f5f5c726683fa: "open_position_with_token_extensions",
  "7b86510031446262": "close_position",
  "01b6873b9b1963df": "close_position_with_token_extensions",
  f8c69e91e17587c8: "swap",
  "2b04ed0b1ac91e62": "swap_v2",
  "0bbcc1d68d5b95b8": "initialize_tick_array",
  "2921a5c878e78e32": "initialize_dynamic_tick_array",
};

/** Compute budget limits: worst case 1.4M CU × 5M µlamports = 0.007 SOL priority fee per tx. */
export const MAX_COMPUTE_UNITS = 1_400_000;
export const MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS = 5_000_000n;
const CB_IX = { setComputeUnitLimit: 2, setComputeUnitPrice: 3 } as const;

function hexPrefix(data: Uint8Array, n: number): string {
  let s = "";
  for (let i = 0; i < n; i += 1) s += (data[i] ?? 0).toString(16).padStart(2, "0");
  return s;
}

export interface ParsedInstruction {
  programId: string;
  accounts: string[];
  data: Uint8Array;
}

export interface ParsedTransaction {
  bytes: number;
  version: "legacy" | 0;
  signatureCount: number;
  numRequiredSignatures: number;
  staticKeys: string[];
  signers: string[];
  feePayer: string;
  recentBlockhash: string;
  instructions: ParsedInstruction[];
  addressTableLookups: number;
  /** Message bytes (what signers sign). */
  message: Uint8Array;
  /** Offset of the message inside the wire bytes. */
  messageOffset: number;
  /** Static keys the message marks writable. */
  writable: string[];
}

function readCompactU16(buf: Uint8Array, offset: number): [number, number] {
  let value = 0;
  let size = 0;
  for (;;) {
    const b = buf[offset + size];
    if (b === undefined) throw new Error("truncated compact-u16");
    value |= (b & 0x7f) << (7 * size);
    size += 1;
    if ((b & 0x80) === 0) break;
    if (size > 3) throw new Error("bad compact-u16");
  }
  return [value, size];
}

export function parseTransaction(wire: Uint8Array): ParsedTransaction {
  let o = 0;
  const [sigCount, s1] = readCompactU16(wire, o);
  o += s1 + sigCount * 64;
  const messageOffset = o;
  if (o >= wire.length) throw new Error("truncated transaction");
  let version: "legacy" | 0 = "legacy";
  if ((wire[o]! & 0x80) !== 0) {
    const v = wire[o]! & 0x7f;
    if (v !== 0) throw new Error(`unsupported transaction version ${v}`);
    version = 0;
    o += 1;
  }
  const numRequiredSignatures = wire[o]!;
  const numReadonlySigned = wire[o + 1]!;
  const numReadonlyUnsigned = wire[o + 2]!;
  o += 3;
  const [keyCount, s2] = readCompactU16(wire, o);
  o += s2;
  const staticKeys: string[] = [];
  for (let i = 0; i < keyCount; i += 1) {
    if (o + 32 > wire.length) throw new Error("truncated keys");
    staticKeys.push(base58Encode(wire.subarray(o, o + 32)));
    o += 32;
  }
  const recentBlockhash = base58Encode(wire.subarray(o, o + 32));
  o += 32;
  const [ixCount, s3] = readCompactU16(wire, o);
  o += s3;
  const instructions: ParsedInstruction[] = [];
  for (let i = 0; i < ixCount; i += 1) {
    const programIndex = wire[o]!;
    o += 1;
    const [nAcc, s4] = readCompactU16(wire, o);
    o += s4;
    const accounts: string[] = [];
    for (let j = 0; j < nAcc; j += 1) {
      const idx = wire[o + j]!;
      accounts.push(staticKeys[idx] ?? `lookup:${idx}`);
    }
    o += nAcc;
    const [nData, s5] = readCompactU16(wire, o);
    o += s5;
    const data = wire.slice(o, o + nData);
    o += nData;
    instructions.push({ programId: staticKeys[programIndex] ?? `lookup:${programIndex}`, accounts, data });
  }
  let addressTableLookups = 0;
  if (version === 0) {
    const [n, s6] = readCompactU16(wire, o);
    addressTableLookups = n;
    o += s6;
  }
  return {
    bytes: wire.length,
    version,
    signatureCount: sigCount,
    numRequiredSignatures,
    staticKeys,
    signers: staticKeys.slice(0, numRequiredSignatures),
    feePayer: staticKeys[0] ?? "",
    recentBlockhash,
    instructions,
    addressTableLookups,
    message: wire.slice(messageOffset),
    messageOffset,
    writable: staticKeys.filter((_, i) =>
      i < numRequiredSignatures ? i < numRequiredSignatures - numReadonlySigned : i < staticKeys.length - numReadonlyUnsigned
    ),
  };
}

function u64(data: Uint8Array, offset: number): bigint {
  let v = 0n;
  for (let i = 7; i >= 0; i -= 1) v = (v << 8n) + BigInt(data[offset + i] ?? 0);
  return v;
}

export interface TxPolicy {
  owner: string;
  /** Extra signers the device itself created (e.g. a fresh position mint keypair). */
  extraSigners?: string[];
  allowedPrograms?: string[];
  /** Yield AI fee destinations: recipient ATA → max total raw amount allowed in this tx. */
  feeDestinations?: Record<string, { mint: string; maxRaw: bigint }>;
  /** The owner's own token accounts (wSOL wrapping, swaps); transfers there are fine. */
  ownDestinations?: string[];
  /** If set, every Whirlpool instruction must reference this pool. */
  expectedPool?: string;
  /** If set, at least one Whirlpool instruction must reference this position mint or its PDA. */
  expectedPositionRefs?: string[];
  /**
   * Accounts the device itself knows (pool vaults read on-chain, the owner's position token
   * accounts). Writable accounts in Orca instructions must be known, owned by the owner, owned by
   * the Whirlpool program, or not exist yet (`accountOwners[a] === null`).
   */
  knownAccounts?: string[];
  /** Owner program of accounts, read by the device from its own RPC (null = account does not exist). */
  accountOwners?: Record<string, string | null>;
  maxBytes?: number;
  maxComputeUnits?: number;
  maxComputeUnitPriceMicroLamports?: bigint;
}

export interface TxCheckResult {
  ok: boolean;
  violations: string[];
  feeTransfers: Array<{ destination: string; mint: string; amountRaw: bigint }>;
  /** True when an Orca instruction references the chosen position (or the policy names none). A
   * swap-only transaction may lack it; the caller must then require it of another transaction. */
  referencesPosition: boolean;
}

const TOKEN_IX = { transfer: 3, approve: 4, setAuthority: 6, closeAccount: 9, transferChecked: 12, approveChecked: 13, syncNative: 17 } as const;
/** Token instructions a transaction from our server may contain at the top level. */
const TOKEN_IX_ALLOWED = new Set<number>([TOKEN_IX.transfer, TOKEN_IX.closeAccount, TOKEN_IX.transferChecked, TOKEN_IX.syncNative]);

/** SPEC §7: owner is the only signer (plus device-made keys) and the fee payer; allowlisted programs; fee transfers only to the pinned recipient within the pinned share; size limit. */
export function checkTransaction(tx: ParsedTransaction, policy: TxPolicy): TxCheckResult {
  const v: string[] = [];
  const allowed = new Set(policy.allowedPrograms ?? DEFAULT_ALLOWED_PROGRAMS);
  const signersOk = new Set([policy.owner, ...(policy.extraSigners ?? [])]);
  const own = new Set(policy.ownDestinations ?? []);
  const feeDest = policy.feeDestinations ?? {};
  const feeTotals = new Map<string, bigint>();
  const feeTransfers: TxCheckResult["feeTransfers"] = [];

  if (tx.bytes > (policy.maxBytes ?? MAX_TX_BYTES)) v.push(`transaction is ${tx.bytes} bytes (max ${policy.maxBytes ?? MAX_TX_BYTES})`);
  if (tx.feePayer !== policy.owner) v.push("fee payer is not your wallet");
  for (const s of tx.signers) if (!signersOk.has(s)) v.push(`unexpected signer ${s}`);
  if (!tx.signers.includes(policy.owner)) v.push("your wallet is not a signer");
  if (tx.addressTableLookups > 0) v.push("address lookup tables are not allowed");

  let sawPositionRef = !policy.expectedPositionRefs || policy.expectedPositionRefs.length === 0;
  const orcaNames: string[] = [];
  const writable = new Set(tx.writable);
  const trusted = new Set<string>([
    policy.owner,
    ...(policy.extraSigners ?? []),
    ...(policy.ownDestinations ?? []),
    ...(policy.knownAccounts ?? []),
    ...(policy.expectedPositionRefs ?? []),
    ...(policy.expectedPool ? [policy.expectedPool] : []),
  ]);
  const cbSeen = new Set<number>();
  for (const ix of tx.instructions) {
    if (!allowed.has(ix.programId)) {
      v.push(`program not allowed: ${ix.programId}`);
      continue;
    }
    if (ix.programId === PROGRAMS.computeBudget) {
      const kind = ix.data[0];
      if (kind === CB_IX.setComputeUnitLimit) {
        const units = (ix.data[1] ?? 0) | ((ix.data[2] ?? 0) << 8) | ((ix.data[3] ?? 0) << 16) | ((ix.data[4] ?? 0) * 2 ** 24);
        if (ix.data.length !== 5 || units > (policy.maxComputeUnits ?? MAX_COMPUTE_UNITS)) v.push(`compute unit limit ${units} is above the allowed maximum`);
      } else if (kind === CB_IX.setComputeUnitPrice) {
        const price = u64(ix.data, 1);
        if (ix.data.length !== 9 || price > (policy.maxComputeUnitPriceMicroLamports ?? MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS)) {
          v.push(`priority fee ${price} µlamports per compute unit is above the allowed maximum`);
        }
      } else {
        v.push(`compute budget instruction ${kind} is not allowed`);
      }
      if (kind !== undefined && cbSeen.has(kind)) v.push("duplicate compute budget instruction");
      if (kind !== undefined) cbSeen.add(kind);
    }
    if (ix.programId === PROGRAMS.whirlpool) {
      const name = ORCA_ALLOWED_IX[hexPrefix(ix.data, 8)];
      if (!name) v.push(`Orca instruction ${hexPrefix(ix.data, 8)} is not allowed`);
      orcaNames.push(name ?? "unknown");
      // Every Orca instruction must touch the chosen pool or the chosen position (close-position
      // instructions only reference the position).
      const refsPool = !policy.expectedPool || ix.accounts.includes(policy.expectedPool);
      const refsPosition = policy.expectedPositionRefs?.some((r) => ix.accounts.includes(r)) ?? false;
      if (!refsPool && !refsPosition) v.push("an Orca instruction references a different pool or position");
      if (policy.expectedPositionRefs?.some((r) => ix.accounts.includes(r))) sawPositionRef = true;
      if (policy.accountOwners) {
        for (const a of ix.accounts) {
          if (!writable.has(a) || trusted.has(a)) continue;
          const o = policy.accountOwners[a];
          if (o === null || o === PROGRAMS.whirlpool) continue;
          v.push(o === undefined ? `Orca instruction writes to an unchecked account ${a}` : `Orca instruction writes to a foreign account ${a}`);
        }
      }
    }
    if (ix.programId === PROGRAMS.token || ix.programId === PROGRAMS.token2022) {
      const kind = ix.data[0];
      if (kind === TOKEN_IX.approve || kind === TOKEN_IX.approveChecked || kind === TOKEN_IX.setAuthority) {
        v.push("token approval or authority change is not allowed");
      } else if (kind === undefined || !TOKEN_IX_ALLOWED.has(kind)) {
        v.push(`token instruction ${kind} is not allowed`);
      } else if (kind === TOKEN_IX.transfer || kind === TOKEN_IX.transferChecked) {
        const dest = kind === TOKEN_IX.transfer ? ix.accounts[1] : ix.accounts[2];
        const mint = kind === TOKEN_IX.transferChecked ? ix.accounts[1] : undefined;
        const amount = u64(ix.data, 1);
        if (dest && own.has(dest)) {
          /* moving the user's own tokens between the user's own accounts */
        } else if (dest && feeDest[dest]) {
          const rule = feeDest[dest]!;
          if (mint !== rule.mint) v.push("fee transfer must be a checked transfer of the expected token");
          // Totals per mint, so splitting the fee over several recipient accounts cannot exceed the cap.
          const total = (feeTotals.get(rule.mint) ?? 0n) + amount;
          feeTotals.set(rule.mint, total);
          if (total > rule.maxRaw) v.push(`fee transfer ${total} exceeds the allowed ${rule.maxRaw}`);
          feeTransfers.push({ destination: dest, mint: rule.mint, amountRaw: amount });
        } else {
          v.push(`token transfer to an unknown account ${dest}`);
        }
      } else if (kind === TOKEN_IX.closeAccount) {
        if (ix.accounts[1] !== policy.owner) v.push("closing a token account must return rent to your wallet");
      }
    }
    if (ix.programId === PROGRAMS.system) {
      const kind = (ix.data[0] ?? 0) | ((ix.data[1] ?? 0) << 8) | ((ix.data[2] ?? 0) << 16) | ((ix.data[3] ?? 0) << 24);
      if (kind === 2) {
        const dest = ix.accounts[1];
        if (!dest || !own.has(dest)) v.push(`SOL transfer to an unknown account ${dest}`);
      } else {
        v.push(`system instruction ${kind} is not allowed`);
      }
    }
  }
  // A swap-first open sends the swap as its own transaction: it touches the chosen pool (checked
  // above) but not the position. Only a transaction of nothing but Orca swaps may omit the position.
  const swapOnly = orcaNames.length > 0 && orcaNames.every((n) => n === "swap" || n === "swap_v2");
  if (!sawPositionRef && !swapOnly) v.push("no Orca instruction references the chosen position");
  return { ok: v.length === 0, violations: v, feeTransfers, referencesPosition: sawPositionRef };
}

export function base64ToBytesSafe(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
