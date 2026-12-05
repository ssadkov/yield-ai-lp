/**
 * Decoders for Orca Whirlpool and SPL mint accounts. Offsets ported from
 * reference/yieldai-orca/userPositions.route.ts (pre-2026-12-01 Yield AI code).
 */
import { base58Encode } from "./base58";

export const WHIRLPOOL_PROGRAM_ID = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const ZERO_PUBKEY = "11111111111111111111111111111111";

/** Fee rate denominator of Whirlpools: feeRate 400 = 0.04 %. */
export const FEE_RATE_DENOMINATOR = 1_000_000;

function view(data: Uint8Array) {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}
function u128(data: Uint8Array, offset: number): bigint {
  let out = 0n;
  for (let i = 15; i >= 0; i -= 1) out = (out << 8n) + BigInt(data[offset + i] ?? 0);
  return out;
}
function pubkey(data: Uint8Array, offset: number): string {
  return base58Encode(data.subarray(offset, offset + 32));
}

export interface WhirlpoolAccount {
  address: string;
  whirlpoolsConfig: string;
  tickSpacing: number;
  /** Raw fee rate (hundredths of a basis point); fraction = feeRate / 1e6. */
  feeRateRaw: number;
  feeRate: number;
  protocolFeeRate: number;
  liquidity: bigint;
  sqrtPrice: bigint;
  tickCurrentIndex: number;
  tokenMintA: string;
  tokenVaultA: string;
  tokenMintB: string;
  tokenVaultB: string;
  /** Q64.64 fee growth per unit of liquidity, all time (wrapping u128). */
  feeGrowthGlobalA: bigint;
  feeGrowthGlobalB: bigint;
  rewardMints: string[];
}

export function decodeWhirlpool(data: Uint8Array, address: string): WhirlpoolAccount {
  if (data.length < 653) throw new Error("not a Whirlpool account (size)");
  const v = view(data);
  const feeRateRaw = v.getUint16(45, true);
  return {
    address,
    whirlpoolsConfig: pubkey(data, 8),
    tickSpacing: v.getUint16(41, true),
    feeRateRaw,
    feeRate: feeRateRaw / FEE_RATE_DENOMINATOR,
    protocolFeeRate: v.getUint16(47, true),
    liquidity: u128(data, 49),
    sqrtPrice: u128(data, 65),
    tickCurrentIndex: v.getInt32(81, true),
    tokenMintA: pubkey(data, 101),
    tokenVaultA: pubkey(data, 133),
    tokenMintB: pubkey(data, 181),
    tokenVaultB: pubkey(data, 213),
    feeGrowthGlobalA: u128(data, 165),
    feeGrowthGlobalB: u128(data, 245),
    rewardMints: [pubkey(data, 269), pubkey(data, 397), pubkey(data, 525)].filter((m) => m !== ZERO_PUBKEY),
  };
}

export interface PositionAccount {
  address: string;
  whirlpool: string;
  positionMint: string;
  liquidity: bigint;
  tickLowerIndex: number;
  tickUpperIndex: number;
  feeGrowthCheckpointA: bigint;
  feeGrowthCheckpointB: bigint;
  feeOwedA: bigint;
  feeOwedB: bigint;
  rewardOwed: bigint[];
}

export function decodePosition(data: Uint8Array, address: string): PositionAccount {
  if (data.length < 216) throw new Error("not a Whirlpool position account (size)");
  const v = view(data);
  return {
    address,
    whirlpool: pubkey(data, 8),
    positionMint: pubkey(data, 40),
    liquidity: u128(data, 72),
    tickLowerIndex: v.getInt32(88, true),
    tickUpperIndex: v.getInt32(92, true),
    feeGrowthCheckpointA: u128(data, 96),
    feeGrowthCheckpointB: u128(data, 120),
    feeOwedA: v.getBigUint64(112, true),
    feeOwedB: v.getBigUint64(136, true),
    rewardOwed: [v.getBigUint64(160, true), v.getBigUint64(184, true), v.getBigUint64(208, true)],
  };
}

export interface MintExtensionInfo {
  /** Token-2022 extension type ids present. */
  types: number[];
  transferFeeBps?: number;
  transferFeeActive?: boolean;
  transferHookProgram?: string | null;
  permanentDelegate?: string | null;
  nonTransferable?: boolean;
  defaultAccountStateFrozen?: boolean;
}

export interface MintAccount {
  address: string;
  programId: string;
  isToken2022: boolean;
  decimals: number;
  supply: bigint;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: MintExtensionInfo;
}

/** Token-2022 extension type ids (spl-token-2022 ExtensionType). */
export const EXT = {
  TransferFeeConfig: 1,
  DefaultAccountState: 6,
  NonTransferable: 9,
  PermanentDelegate: 12,
  TransferHook: 14,
} as const;

export function decodeMint(data: Uint8Array, address: string, owner: string): MintAccount {
  if (owner !== TOKEN_PROGRAM_ID && owner !== TOKEN_2022_PROGRAM_ID) throw new Error("not an SPL mint");
  if (data.length < 82) throw new Error("not an SPL mint (size)");
  const v = view(data);
  const mintAuthority = v.getUint32(0, true) === 1 ? pubkey(data, 4) : null;
  const freezeAuthority = v.getUint32(46, true) === 1 ? pubkey(data, 50) : null;
  const extensions: MintExtensionInfo = { types: [] };
  if (owner === TOKEN_2022_PROGRAM_ID && data.length > 166) {
    // Base mint padded to 165 bytes, then 1 byte account type, then TLV entries.
    let off = 166;
    while (off + 4 <= data.length) {
      const type = v.getUint16(off, true);
      const len = v.getUint16(off + 2, true);
      const start = off + 4;
      if (type === 0 && len === 0) break;
      extensions.types.push(type);
      if (type === EXT.TransferFeeConfig && len >= 108) {
        // authority(32) withdraw authority(32) withheld(8) older{epoch8,max8,bps2} newer{epoch8,max8,bps2}
        const olderBps = v.getUint16(start + 72 + 16, true);
        const newerBps = v.getUint16(start + 90 + 16, true);
        extensions.transferFeeBps = Math.max(olderBps, newerBps);
        extensions.transferFeeActive = extensions.transferFeeBps > 0;
      } else if (type === EXT.TransferHook && len >= 64) {
        const prog = pubkey(data, start + 32);
        extensions.transferHookProgram = prog === ZERO_PUBKEY ? null : prog;
      } else if (type === EXT.PermanentDelegate && len >= 32) {
        const d = pubkey(data, start);
        extensions.permanentDelegate = d === ZERO_PUBKEY ? null : d;
      } else if (type === EXT.NonTransferable) {
        extensions.nonTransferable = true;
      } else if (type === EXT.DefaultAccountState && len >= 1) {
        extensions.defaultAccountStateFrozen = data[start] === 2;
      }
      off = start + len;
    }
  }
  return {
    address,
    programId: owner,
    isToken2022: owner === TOKEN_2022_PROGRAM_ID,
    decimals: data[44] ?? 0,
    supply: v.getBigUint64(36, true),
    mintAuthority,
    freezeAuthority,
    extensions,
  };
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
