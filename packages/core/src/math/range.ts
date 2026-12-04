import {
  getInitializableTickIndex,
  priceToTickIndex,
  tickIndexToPrice,
  isTickIndexInBounds,
} from "@orca-so/whirlpools-core";
import type { WithAssumptions } from "../types.js";

/** Expected days until price first leaves a symmetric log range of half-width w: (w/σ_daily)². */
export function expectedDaysInRange(halfWidthLog: number, sigmaDaily: number): number {
  if (!(sigmaDaily > 0) || !(halfWidthLog > 0)) return 0;
  return (halfWidthLog / sigmaDaily) ** 2;
}

/** Inverse of expectedDaysInRange: w = σ_daily · √days. */
export function halfWidthForTargetDays(targetDays: number, sigmaDaily: number): number {
  if (!(targetDays > 0) || !(sigmaDaily > 0)) return 0;
  return sigmaDaily * Math.sqrt(targetDays);
}

/** "±10 %" in the UI means the upper bound is p·1.10; convert to a log half-width ln(1+pct). */
export function widthPctToLog(widthPct: number): number {
  return Math.log(1 + widthPct / 100);
}

export function logToWidthPct(halfWidthLog: number): number {
  return (Math.exp(halfWidthLog) - 1) * 100;
}

export interface SnappedRange extends WithAssumptions {
  price: number;
  halfWidthLog: number;
  /** Ideal (unsnapped) bounds. */
  idealLower: number;
  idealUpper: number;
  tickLower: number;
  tickUpper: number;
  /** Prices at the snapped ticks (token B per token A, decimal adjusted). */
  lowerPrice: number;
  upperPrice: number;
  /** Effective half-width after snapping: ln(upper/lower)/2. */
  effectiveHalfWidthLog: number;
  lowerPct: number;
  upperPct: number;
}

/**
 * Symmetric range in log space around `price`, snapped outward to initializable ticks of the
 * pool's tick spacing using @orca-so/whirlpools-core.
 */
export function rangeFromHalfWidth(params: {
  price: number;
  halfWidthLog: number;
  tickSpacing: number;
  decimalsA: number;
  decimalsB: number;
}): SnappedRange {
  const { price, halfWidthLog, tickSpacing, decimalsA, decimalsB } = params;
  if (!(price > 0)) throw new Error("price must be > 0");
  if (!(halfWidthLog > 0)) throw new Error("width must be > 0");
  if (!(tickSpacing > 0)) throw new Error("tickSpacing must be > 0");
  const idealLower = price * Math.exp(-halfWidthLog);
  const idealUpper = price * Math.exp(halfWidthLog);
  let tickLower = getInitializableTickIndex(priceToTickIndex(idealLower, decimalsA, decimalsB), tickSpacing, false);
  let tickUpper = getInitializableTickIndex(priceToTickIndex(idealUpper, decimalsA, decimalsB), tickSpacing, true);
  if (tickUpper <= tickLower) tickUpper = tickLower + tickSpacing;
  if (!isTickIndexInBounds(tickLower) || !isTickIndexInBounds(tickUpper)) {
    throw new Error("range is outside the valid tick bounds");
  }
  const lowerPrice = tickIndexToPrice(tickLower, decimalsA, decimalsB);
  const upperPrice = tickIndexToPrice(tickUpper, decimalsA, decimalsB);
  return {
    price,
    halfWidthLog,
    idealLower,
    idealUpper,
    tickLower,
    tickUpper,
    lowerPrice,
    upperPrice,
    effectiveHalfWidthLog: Math.log(upperPrice / lowerPrice) / 2,
    lowerPct: (lowerPrice / price - 1) * 100,
    upperPct: (upperPrice / price - 1) * 100,
    method: "lower = p·e^(−w), upper = p·e^(+w), snapped outward to the pool's tick spacing.",
    assumptions: ["Snapping can make the range slightly wider than requested."],
  };
}

/** Range from explicit tick indexes (e.g. an existing position). */
export function rangeFromTicks(params: {
  price: number;
  tickLower: number;
  tickUpper: number;
  decimalsA: number;
  decimalsB: number;
}) {
  const lowerPrice = tickIndexToPrice(params.tickLower, params.decimalsA, params.decimalsB);
  const upperPrice = tickIndexToPrice(params.tickUpper, params.decimalsA, params.decimalsB);
  return { lowerPrice, upperPrice, halfWidthLog: Math.log(upperPrice / lowerPrice) / 2 };
}
