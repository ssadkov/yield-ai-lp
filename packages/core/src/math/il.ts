import { tickIndexToPrice } from "@orca-so/whirlpools-core";
import { amountsForLiquidity, rawToUi, sqrtPriceFromPrice } from "./liquidity.js";
import type { WithAssumptions } from "../types.js";

export interface Scenario {
  label: string;
  /** Price of token A in token B at the end of the period. */
  price: number;
  changePct: number;
  amountA: number;
  amountB: number;
  positionUsd: number;
  holdUsd: number;
  /** positionUsd − holdUsd (negative = impermanent loss). */
  vsHoldUsd: number;
  vsHoldPct: number;
  composition: string;
}

export interface ScenarioSet extends WithAssumptions {
  scenarios: Scenario[];
}

function composition(a: number, b: number, price: number, symA: string, symB: string): string {
  const va = a * price;
  const total = va + b;
  if (total <= 0) return "empty";
  const pa = Math.round((va / total) * 100);
  if (pa >= 100) return `100 % ${symA}`;
  if (pa <= 0) return `100 % ${symB}`;
  return `${pa} % ${symA} / ${100 - pa} % ${symB}`;
}

/**
 * Position value vs simply holding the initial amounts at end prices p' = p·m for each multiplier,
 * and at the two range edges. Amounts at p' come from whirlpools-core (clamped by the CLMM math).
 */
export function impermanentLossScenarios(params: {
  liquidity: bigint;
  tickLower: number;
  tickUpper: number;
  price: number;
  initialAmountA: number;
  initialAmountB: number;
  decimalsA: number;
  decimalsB: number;
  priceBUsd: number;
  symbolA: string;
  symbolB: string;
  multipliers?: number[];
}): ScenarioSet {
  const multipliers = params.multipliers ?? [0.8, 0.9, 1.1, 1.2];
  const lowerPrice = tickIndexToPrice(params.tickLower, params.decimalsA, params.decimalsB);
  const upperPrice = tickIndexToPrice(params.tickUpper, params.decimalsA, params.decimalsB);
  const points: Array<{ label: string; price: number }> = [
    ...multipliers.map((m) => ({ label: `${m >= 1 ? "+" : ""}${Math.round((m - 1) * 100)} %`, price: params.price * m })),
    { label: "lower edge", price: lowerPrice },
    { label: "upper edge", price: upperPrice },
  ].sort((a, b) => a.price - b.price);

  const scenarios = points.map(({ label, price }) => {
    const sqrt = sqrtPriceFromPrice(price, params.decimalsA, params.decimalsB);
    const { a, b } = amountsForLiquidity(params.liquidity, sqrt, params.tickLower, params.tickUpper);
    const amountA = rawToUi(a, params.decimalsA);
    const amountB = rawToUi(b, params.decimalsB);
    const positionUsd = (amountA * price + amountB) * params.priceBUsd;
    const holdUsd = (params.initialAmountA * price + params.initialAmountB) * params.priceBUsd;
    const vsHoldUsd = positionUsd - holdUsd;
    return {
      label,
      price,
      changePct: (price / params.price - 1) * 100,
      amountA,
      amountB,
      positionUsd,
      holdUsd,
      vsHoldUsd,
      vsHoldPct: holdUsd > 0 ? (vsHoldUsd / holdUsd) * 100 : 0,
      composition: composition(amountA, amountB, price, params.symbolA, params.symbolB),
    };
  });
  return {
    scenarios,
    method: "Token amounts at the end price from the CLMM math (whirlpools-core), valued at that price; hold = the initial amounts valued at the same price.",
    assumptions: [
      `${params.symbolB} keeps its current USD price.`,
      "Fees earned are not included — compare with the fee estimate.",
      "Price reaches the scenario level at the end of the period; the path does not matter for the position value.",
    ],
  };
}
