import { volatilityFromCandles, type Candle, type Source, type Timeframe } from "@yield-ai-lp/core";
import type { Deps } from "./deps";
import { TTL } from "./cache";
import { HttpError } from "./http";

export interface History {
  candles: Candle[];
  timeframe: Timeframe;
  aggregate: number;
  source: Source;
}

/** Parse "30d" / "7d" / "48h" into seconds. */
export function parseWindow(w: string | null | undefined, fallback = "30d"): number {
  const m = /^(\d{1,4})([dh])$/.exec((w ?? fallback).trim());
  if (!m) throw new HttpError(400, "window must look like 30d or 48h");
  const n = Number(m[1]);
  const s = m[2] === "d" ? n * 86400 : n * 3600;
  if (s <= 0 || s > 180 * 86400) throw new HttpError(400, "window must be between 1h and 180d");
  return s;
}

/**
 * CoinGecko OHLCV for a pool, priced as token A in token B (`currency=token&token=<mintA>`), so
 * it lines up with the on-chain price whichever token CoinGecko calls "base". Volume is USD.
 */
export async function loadHistory(deps: Deps, pool: string, mintA: string, timeframe: Timeframe, windowSeconds: number): Promise<History> {
  const aggregate = 1;
  const step = timeframe === "day" ? 86400 : timeframe === "hour" ? 3600 : 60;
  const limit = Math.min(1000, Math.max(2, Math.ceil(windowSeconds / step)));
  const r = await deps.cache.memo(
    `cg:ohlcv:${pool}:${timeframe}:${limit}:${mintA}`,
    TTL.ohlcv,
    () => deps.cg.ohlcv(pool, timeframe, { aggregate, limit, currency: "token", token: mintA }),
    (x) => x.ok
  );
  if (!r.ok) {
    throw new HttpError(r.reason === "needs-plan" ? 402 : 503, `CoinGecko price history unavailable: ${r.message}`, {
      coingecko: { reason: r.reason, requiredPlan: r.requiredPlan },
    });
  }
  if (r.data.candles.length < 2) throw new HttpError(503, "CoinGecko returned too little price history for this pool");
  return { candles: r.data.candles, timeframe, aggregate, source: r.source };
}

export function volatilitySummary(h: History) {
  const v = volatilityFromCandles(h.candles, h.timeframe, h.aggregate);
  return {
    sigmaDaily: v.sigmaDaily,
    sigmaAnnual: v.sigmaAnnual,
    sigmaPerCandle: v.sigmaPerCandle,
    candlesUsed: v.candlesUsed,
    timeframe: v.timeframe,
    from: v.from ? new Date(v.from * 1000).toISOString() : null,
    to: v.to ? new Date(v.to * 1000).toISOString() : null,
    method: v.method,
    assumptions: v.assumptions,
  };
}
