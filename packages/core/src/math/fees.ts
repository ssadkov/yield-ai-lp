import type { WithAssumptions } from "../types.js";

/** L_pos / (L_active + L_pos) as a float. */
export function liquidityShare(liquidityPos: bigint, liquidityActive: bigint): number {
  if (liquidityPos <= 0n) return 0;
  const total = liquidityActive + liquidityPos;
  // Scale to keep precision when converting to Number.
  return Number((liquidityPos * 1_000_000_000n) / total) / 1_000_000_000;
}

export interface FeeEstimate extends WithAssumptions {
  poolFees24hUsd: number;
  share: number;
  feesPerDayUsd: number;
  /** Simple (non-compounded) APR in % of the position value, while in range. */
  feeAprPct: number;
}

/**
 * fees/day ≈ volume24h · feeRate · L_pos / (L_active + L_pos), while in range.
 * `feeRate` is a fraction (0.0004 = 0.04 %), read from the Whirlpool account on-chain.
 */
export function estimateFees(params: {
  volume24hUsd: number;
  feeRate: number;
  liquidityPos: bigint;
  liquidityActive: bigint;
  positionValueUsd: number;
}): FeeEstimate {
  const poolFees24hUsd = Math.max(0, params.volume24hUsd) * params.feeRate;
  const share = liquidityShare(params.liquidityPos, params.liquidityActive);
  const feesPerDayUsd = poolFees24hUsd * share;
  const feeAprPct = params.positionValueUsd > 0 ? (feesPerDayUsd * 365 * 100) / params.positionValueUsd : 0;
  return {
    poolFees24hUsd,
    share,
    feesPerDayUsd,
    feeAprPct,
    method:
      "fees/day ≈ CoinGecko 24h volume × on-chain fee rate × your liquidity / (active liquidity + your liquidity).",
    assumptions: [
      "Only while the price stays inside your range.",
      "Other LPs' liquidity and the 24h volume stay as they are now.",
      "Includes the protocol's share of the swap fee, so it slightly overstates LP income.",
      "Fee APR is not profit: see the price scenarios for impermanent loss.",
    ],
  };
}

/** Fee APR of the whole pool from volume: volume24h · feeRate · 365 / TVL, in %. */
export function poolFeeAprPct(volume24hUsd: number, feeRate: number, tvlUsd: number): number {
  if (!(tvlUsd > 0)) return 0;
  return (volume24hUsd * feeRate * 365 * 100) / tvlUsd;
}
