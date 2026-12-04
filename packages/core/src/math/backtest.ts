import {
  getInitializableTickIndex,
  priceToTickIndex,
  tickIndexToPrice,
} from "@orca-so/whirlpools-core";
import { normaliseCandles } from "./volatility.js";
import { amountsForLiquidity, positionFromUsd, rawToUi, sqrtPriceFromPrice } from "./liquidity.js";
import type { Candle, WithAssumptions } from "../types.js";

export interface BacktestStrategyResult {
  inRangeShare: number;
  inRangeHours: number;
  estFeesUsd: number;
  rebalances: number;
  endValueUsd: number;
}

export interface BacktestResult extends WithAssumptions {
  hours: number;
  from?: number;
  to?: number;
  startPrice: number;
  endPrice: number;
  depositUsd: number;
  holdEndValueUsd: number;
  /** Range opened once at the start price, never moved. */
  static: BacktestStrategyResult;
  /** Range re-centred at the close of every candle that ends outside it. */
  recentre: BacktestStrategyResult;
}

function snap(price: number, w: number, tickSpacing: number, dA: number, dB: number) {
  const tl = getInitializableTickIndex(priceToTickIndex(price * Math.exp(-w), dA, dB), tickSpacing, false);
  let tu = getInitializableTickIndex(priceToTickIndex(price * Math.exp(w), dA, dB), tickSpacing, true);
  if (tu <= tl) tu = tl + tickSpacing;
  return {
    tl,
    tu,
    lower: tickIndexToPrice(tl, dA, dB),
    upper: tickIndexToPrice(tu, dA, dB),
  };
}

/**
 * Backtest a symmetric range of log half-width `halfWidthLog` over hourly candles whose closes are
 * the price of token A in token B and whose volume is in USD (CoinGecko OHLCV).
 */
export function backtestRange(params: {
  candles: readonly Candle[];
  halfWidthLog: number;
  tickSpacing: number;
  decimalsA: number;
  decimalsB: number;
  feeRate: number;
  depositUsd: number;
  /** Today's share L_pos/(L_active+L_pos), used as a constant hourly share of pool fees. */
  liquidityShare: number;
  priceBUsd: number;
}): BacktestResult {
  const candles = normaliseCandles(params.candles);
  if (candles.length < 2) throw new Error("need at least 2 candles for a backtest");
  const { halfWidthLog: w, tickSpacing, decimalsA: dA, decimalsB: dB, feeRate, depositUsd, liquidityShare, priceBUsd } = params;
  const first = candles[0]!;
  const last = candles[candles.length - 1]!;
  const startPrice = first.o > 0 ? first.o : first.c;
  const endPrice = last.c;

  const open = (price: number, valueUsd: number) => {
    const r = snap(price, w, tickSpacing, dA, dB);
    const pos = positionFromUsd({
      amountUsd: valueUsd,
      sqrtPrice: sqrtPriceFromPrice(price, dA, dB),
      tickLower: r.tl,
      tickUpper: r.tu,
      decimalsA: dA,
      decimalsB: dB,
      priceAUsd: price * priceBUsd,
      priceBUsd,
    });
    return { ...r, liquidity: pos.liquidity, amountA: pos.amountA, amountB: pos.amountB };
  };
  const valueAt = (pos: { liquidity: bigint; tl: number; tu: number }, price: number) => {
    const { a, b } = amountsForLiquidity(pos.liquidity, sqrtPriceFromPrice(price, dA, dB), pos.tl, pos.tu);
    return (rawToUi(a, dA) * price + rawToUi(b, dB)) * priceBUsd;
  };

  // Static strategy
  const s0 = open(startPrice, depositUsd);
  let sIn = 0;
  let sFees = 0;
  let sExits = 0;
  let wasIn = true;
  for (const c of candles) {
    const inside = c.c >= s0.lower && c.c <= s0.upper;
    if (inside) {
      sIn += 1;
      sFees += c.v * feeRate * liquidityShare;
    }
    if (wasIn && !inside) sExits += 1;
    wasIn = inside;
  }

  // Re-centre strategy: value carried over at each rebalance, swap costs ignored.
  let r = open(startPrice, depositUsd);
  let rIn = 0;
  let rFees = 0;
  let rebalances = 0;
  for (const c of candles) {
    const inside = c.c >= r.lower && c.c <= r.upper;
    if (inside) {
      rIn += 1;
      rFees += c.v * feeRate * liquidityShare;
    } else {
      const value = valueAt(r, c.c);
      r = open(c.c, value);
      rebalances += 1;
    }
  }

  const holdEndValueUsd = (s0.amountA * endPrice + s0.amountB) * priceBUsd;
  const n = candles.length;
  return {
    hours: n,
    from: first.t,
    to: last.t,
    startPrice,
    endPrice,
    depositUsd,
    holdEndValueUsd,
    static: {
      inRangeShare: sIn / n,
      inRangeHours: sIn,
      estFeesUsd: sFees,
      rebalances: sExits,
      endValueUsd: valueAt(s0, endPrice),
    },
    recentre: {
      inRangeShare: rIn / n,
      inRangeHours: rIn,
      estFeesUsd: rFees,
      rebalances,
      endValueUsd: valueAt(r, endPrice),
    },
    method:
      "Hourly CoinGecko closes. A range of the same width is opened at the first price; an hour counts as in range when its close is inside. Fees per in-range hour = candle USD volume × fee rate × today's liquidity share.",
    assumptions: [
      "Your share of the pool's liquidity is constant (today's value).",
      "Fees are not compounded and not included in end values.",
      "Re-centre strategy: swap fees, slippage and network fees of each rebalance are ignored.",
      "Static strategy 'rebalances' = number of times the price left the range.",
      "Past prices do not predict future prices.",
    ],
  };
}
