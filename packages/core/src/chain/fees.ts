/**
 * Uncollected trading fees of a Whirlpool position, computed from raw account data only.
 *
 * The phone uses this to cap the Yield AI fee (SPEC §8) from what IT reads on-chain, instead of
 * trusting a number the server sends. Pure TypeScript (no wasm), so it runs in React Native.
 * Formula = Orca's collect-fees quote (fee growth inside the range since the position's checkpoint,
 * times liquidity, Q64.64), without the Token-2022 transfer-fee deduction: the result is an upper
 * bound of what the collect instruction pays out, which is what a cap needs.
 */
import { base58Encode } from "./base58";

export const TICK_ARRAY_SIZE = 88;
const U128 = (1n << 128n) - 1n;
const TICK_DATA_BYTES = 112;

export interface TickFeeGrowth {
  initialized: boolean;
  feeGrowthOutsideA: bigint;
  feeGrowthOutsideB: bigint;
}

export interface TickArrayAccount {
  startTickIndex: number;
  whirlpool: string;
  kind: "fixed" | "dynamic";
  /** Always TICK_ARRAY_SIZE entries; uninitialized ticks have zero growth. */
  ticks: TickFeeGrowth[];
}

function u128At(data: Uint8Array, offset: number): bigint {
  let out = 0n;
  for (let i = 15; i >= 0; i -= 1) out = (out << 8n) + BigInt(data[offset + i] ?? 0);
  return out;
}

function i32At(data: Uint8Array, offset: number): number {
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getInt32(offset, true);
}

/** Tick data layout (112 bytes): liquidity_net i128, liquidity_gross u128, fee_growth_outside_a/b u128, 3 reward growths. */
function tickData(data: Uint8Array, o: number, initialized: boolean): TickFeeGrowth {
  if (o + TICK_DATA_BYTES > data.length) throw new Error("tick array truncated");
  return initialized
    ? { initialized: true, feeGrowthOutsideA: u128At(data, o + 32), feeGrowthOutsideB: u128At(data, o + 48) }
    : { initialized: false, feeGrowthOutsideA: 0n, feeGrowthOutsideB: 0n };
}

export const FIXED_TICK_ARRAY_DISCRIMINATOR = "4561bdbe6e0742bb";
export const DYNAMIC_TICK_ARRAY_DISCRIMINATOR = "11d8f68ee1c7da38";

function hex8(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < 8; i += 1) s += (data[i] ?? 0).toString(16).padStart(2, "0");
  return s;
}

/**
 * Fixed: disc 8 | start i32 | 88 × (initialized u8 + 112) | whirlpool 32.
 * Dynamic: disc 8 | start i32 | whirlpool 32 | tick_bitmap u128 | 88 × (tag u8 [+ 112 if 1]).
 */
export function decodeTickArray(data: Uint8Array): TickArrayAccount {
  const disc = hex8(data);
  const startTickIndex = i32At(data, 8);
  const ticks: TickFeeGrowth[] = [];
  if (disc === FIXED_TICK_ARRAY_DISCRIMINATOR) {
    let o = 12;
    for (let i = 0; i < TICK_ARRAY_SIZE; i += 1) {
      ticks.push(tickData(data, o + 1, data[o] === 1));
      o += 1 + TICK_DATA_BYTES;
    }
    return { startTickIndex, whirlpool: base58Encode(data.subarray(o, o + 32)), kind: "fixed", ticks };
  }
  if (disc === DYNAMIC_TICK_ARRAY_DISCRIMINATOR) {
    const whirlpool = base58Encode(data.subarray(12, 44));
    let o = 60;
    for (let i = 0; i < TICK_ARRAY_SIZE; i += 1) {
      const tag = data[o];
      if (tag === 0) {
        ticks.push({ initialized: false, feeGrowthOutsideA: 0n, feeGrowthOutsideB: 0n });
        o += 1;
      } else if (tag === 1) {
        ticks.push(tickData(data, o + 1, true));
        o += 1 + TICK_DATA_BYTES;
      } else {
        throw new Error("bad dynamic tick tag");
      }
    }
    return { startTickIndex, whirlpool, kind: "dynamic", ticks };
  }
  throw new Error("not a Whirlpool tick array");
}

/** Start index of the tick array holding `tick` (floor division, also for negative ticks). */
export function tickArrayStartIndex(tick: number, tickSpacing: number): number {
  const span = TICK_ARRAY_SIZE * tickSpacing;
  return Math.floor(tick / span) * span;
}

export function tickInArray(arr: TickArrayAccount, tick: number, tickSpacing: number): TickFeeGrowth {
  const offset = (tick - arr.startTickIndex) / tickSpacing;
  if (!Number.isInteger(offset) || offset < 0 || offset >= TICK_ARRAY_SIZE) throw new Error("tick is not in this tick array");
  return arr.ticks[offset]!;
}

export interface FeeQuoteInput {
  tickCurrentIndex: number;
  feeGrowthGlobalA: bigint;
  feeGrowthGlobalB: bigint;
  liquidity: bigint;
  tickLowerIndex: number;
  tickUpperIndex: number;
  feeGrowthCheckpointA: bigint;
  feeGrowthCheckpointB: bigint;
  feeOwedA: bigint;
  feeOwedB: bigint;
  lower: TickFeeGrowth;
  upper: TickFeeGrowth;
}

const sub = (a: bigint, b: bigint) => (a - b) & U128;

function inside(cur: number, lowerIdx: number, upperIdx: number, global: bigint, lowerOut: bigint, upperOut: bigint): bigint {
  const below = cur < lowerIdx ? sub(global, lowerOut) : lowerOut;
  const above = cur < upperIdx ? upperOut : sub(global, upperOut);
  return sub(sub(global, below), above);
}

/** Fees the position can collect right now (raw token units), before any Token-2022 transfer fee. */
export function collectFeesQuote(q: FeeQuoteInput): { feeOwedA: bigint; feeOwedB: bigint } {
  const insideA = inside(q.tickCurrentIndex, q.tickLowerIndex, q.tickUpperIndex, q.feeGrowthGlobalA, q.lower.feeGrowthOutsideA, q.upper.feeGrowthOutsideA);
  const insideB = inside(q.tickCurrentIndex, q.tickLowerIndex, q.tickUpperIndex, q.feeGrowthGlobalB, q.lower.feeGrowthOutsideB, q.upper.feeGrowthOutsideB);
  const deltaA = (sub(insideA, q.feeGrowthCheckpointA) * q.liquidity) >> 64n;
  const deltaB = (sub(insideB, q.feeGrowthCheckpointB) * q.liquidity) >> 64n;
  return { feeOwedA: q.feeOwedA + deltaA, feeOwedB: q.feeOwedB + deltaB };
}
