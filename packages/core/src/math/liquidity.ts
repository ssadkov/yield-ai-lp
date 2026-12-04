import {
  decreaseLiquidityQuote,
  increaseLiquidityQuoteA,
  increaseLiquidityQuoteB,
  priceToSqrtPrice,
} from "@orca-so/whirlpools-core";

export function rawToUi(raw: bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

export function uiToRaw(ui: number, decimals: number): bigint {
  if (!(ui > 0) || !Number.isFinite(ui)) return 0n;
  // Avoid float noise for large values: round to integer of smallest units.
  return BigInt(Math.floor(ui * 10 ** decimals));
}

export interface PositionAmounts {
  liquidity: bigint;
  /** Estimated token amounts deposited (raw units). */
  amountARaw: bigint;
  amountBRaw: bigint;
  /** Max token amounts with slippage. */
  maxARaw: bigint;
  maxBRaw: bigint;
  amountA: number;
  amountB: number;
  valueUsd: number;
}

/** Token amounts (raw) a given liquidity holds at a sqrt price, via whirlpools-core. */
export function amountsForLiquidity(
  liquidity: bigint,
  sqrtPrice: bigint,
  tickLower: number,
  tickUpper: number
): { a: bigint; b: bigint } {
  if (liquidity <= 0n) return { a: 0n, b: 0n };
  const q = decreaseLiquidityQuote(liquidity, 0, sqrtPrice, tickLower, tickUpper);
  return { a: q.tokenEstA, b: q.tokenEstB };
}

const PROBES = [10n ** 12n, 10n ** 9n, 10n ** 6n];

/**
 * Split a USD amount into the token amounts the range needs at the current price and return the
 * position liquidity from whirlpools-core `increaseLiquidityQuote*`.
 */
export function positionFromUsd(params: {
  amountUsd: number;
  sqrtPrice: bigint;
  tickLower: number;
  tickUpper: number;
  decimalsA: number;
  decimalsB: number;
  priceAUsd: number;
  priceBUsd: number;
  slippageBps?: number;
}): PositionAmounts {
  const { amountUsd, sqrtPrice, tickLower, tickUpper, decimalsA, decimalsB, priceAUsd, priceBUsd } = params;
  if (!(amountUsd > 0)) throw new Error("amountUsd must be > 0");
  if (!(priceAUsd > 0) || !(priceBUsd > 0)) throw new Error("USD prices for both tokens are required");
  let probe: { a: bigint; b: bigint } | null = null;
  for (const L of PROBES) {
    try {
      probe = amountsForLiquidity(L, sqrtPrice, tickLower, tickUpper);
      if (probe.a > 0n || probe.b > 0n) break;
    } catch {
      probe = null;
    }
  }
  if (!probe) throw new Error("could not quote liquidity for this range");
  const probeUsd = rawToUi(probe.a, decimalsA) * priceAUsd + rawToUi(probe.b, decimalsB) * priceBUsd;
  if (!(probeUsd > 0)) throw new Error("could not value the range");
  const k = amountUsd / probeUsd;
  const wantA = rawToUi(probe.a, decimalsA) * k;
  const wantB = rawToUi(probe.b, decimalsB) * k;
  return positionFromAmounts({
    amountA: wantA,
    amountB: wantB,
    sqrtPrice,
    tickLower,
    tickUpper,
    decimalsA,
    decimalsB,
    priceAUsd,
    priceBUsd,
    slippageBps: params.slippageBps,
  });
}

/**
 * Liquidity from the token amounts the user wants to deposit. When both are given, the smaller
 * resulting liquidity wins (the other token is partly left over).
 */
export function positionFromAmounts(params: {
  amountA?: number;
  amountB?: number;
  sqrtPrice: bigint;
  tickLower: number;
  tickUpper: number;
  decimalsA: number;
  decimalsB: number;
  priceAUsd: number;
  priceBUsd: number;
  slippageBps?: number;
}): PositionAmounts {
  const slip = params.slippageBps ?? 0;
  const rawA = uiToRaw(params.amountA ?? 0, params.decimalsA);
  const rawB = uiToRaw(params.amountB ?? 0, params.decimalsB);
  const quotes = [] as Array<ReturnType<typeof increaseLiquidityQuoteA>>;
  if (rawA > 0n) {
    try {
      const q = increaseLiquidityQuoteA(rawA, slip, params.sqrtPrice, params.tickLower, params.tickUpper);
      if (q.liquidityDelta > 0n) quotes.push(q);
    } catch {
      /* range holds no token A at this price */
    }
  }
  if (rawB > 0n) {
    try {
      const q = increaseLiquidityQuoteB(rawB, slip, params.sqrtPrice, params.tickLower, params.tickUpper);
      if (q.liquidityDelta > 0n) quotes.push(q);
    } catch {
      /* range holds no token B at this price */
    }
  }
  if (quotes.length === 0) throw new Error("deposit gives zero liquidity for this range");
  const best = quotes.reduce((m, q) => (q.liquidityDelta < m.liquidityDelta ? q : m));
  const amountA = rawToUi(best.tokenEstA, params.decimalsA);
  const amountB = rawToUi(best.tokenEstB, params.decimalsB);
  return {
    liquidity: best.liquidityDelta,
    amountARaw: best.tokenEstA,
    amountBRaw: best.tokenEstB,
    maxARaw: best.tokenMaxA,
    maxBRaw: best.tokenMaxB,
    amountA,
    amountB,
    valueUsd: amountA * params.priceAUsd + amountB * params.priceBUsd,
  };
}

export function sqrtPriceFromPrice(price: number, decimalsA: number, decimalsB: number): bigint {
  return priceToSqrtPrice(price, decimalsA, decimalsB);
}
