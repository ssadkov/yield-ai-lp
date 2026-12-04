import { TIMEFRAME_SECONDS, type Candle, type Timeframe, type WithAssumptions } from "../types.js";

export interface VolatilityResult extends WithAssumptions {
  /** Standard deviation of log returns per candle. */
  sigmaPerCandle: number;
  sigmaDaily: number;
  sigmaAnnual: number;
  candlesUsed: number;
  returnsUsed: number;
  timeframe: Timeframe;
  candleSeconds: number;
  from?: number;
  to?: number;
}

/** Sort candles ascending by time and drop duplicates / non-positive closes. */
export function normaliseCandles(candles: readonly Candle[]): Candle[] {
  const seen = new Set<number>();
  return [...candles]
    .filter((c) => Number.isFinite(c.c) && c.c > 0 && Number.isFinite(c.t))
    .sort((a, b) => a.t - b.t)
    .filter((c) => (seen.has(c.t) ? false : (seen.add(c.t), true)));
}

export function logReturns(closes: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    const prev = closes[i - 1]!;
    const cur = closes[i]!;
    if (prev > 0 && cur > 0) out.push(Math.log(cur / prev));
  }
  return out;
}

/** Sample standard deviation (n − 1). Returns 0 for fewer than 2 values. */
export function stdev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/**
 * Realised volatility from candle closes. σ per candle from log returns, scaled with √time to a
 * day (√(86400 / candleSeconds)) and a year (√365).
 */
export function volatilityFromCandles(
  candles: readonly Candle[],
  timeframe: Timeframe,
  aggregate = 1
): VolatilityResult {
  const sorted = normaliseCandles(candles);
  const candleSeconds = TIMEFRAME_SECONDS[timeframe] * aggregate;
  const returns = logReturns(sorted.map((c) => c.c));
  const sigmaPerCandle = stdev(returns);
  const sigmaDaily = sigmaPerCandle * Math.sqrt(86400 / candleSeconds);
  return {
    sigmaPerCandle,
    sigmaDaily,
    sigmaAnnual: sigmaDaily * Math.sqrt(365),
    candlesUsed: sorted.length,
    returnsUsed: returns.length,
    timeframe,
    candleSeconds,
    from: sorted[0]?.t,
    to: sorted[sorted.length - 1]?.t,
    method: `Standard deviation of log returns of ${sorted.length} ${timeframe} closes, scaled by √time to daily and by √365 to annual.`,
    assumptions: [
      "Past realised volatility is used as the forecast for the planning period.",
      "Returns are treated as independent (random walk, no drift).",
    ],
  };
}
