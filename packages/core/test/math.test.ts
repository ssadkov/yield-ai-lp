import { describe, expect, it } from "vitest";
import {
  backtestRange,
  edgeProximity,
  estimateFees,
  expectedDaysInRange,
  halfWidthForTargetDays,
  impermanentLossScenarios,
  logToWidthPct,
  parseOhlcv,
  poolFeeAprPct,
  positionFromAmounts,
  positionFromUsd,
  rangeFromHalfWidth,
  stdev,
  volatilityFromCandles,
  widthPctToLog,
  type Candle,
} from "../src/index.js";
import { fixture } from "./fixtures.js";

const SQRT_PRICE = 403504023526541976183n; // Orca fixture, price ≈ 47847
const PRICE = 47847.1742380753;

describe("volatility", () => {
  it("fixture: daily σ ≈ 3.1 % on the last 30 daily candles", () => {
    const s = parseOhlcv(fixture("coingecko-onchain-ohlcv-day-cbbtc-usdc.json"));
    const last30 = s.candles.slice(-30);
    const v = volatilityFromCandles(last30, "day");
    expect(v.candlesUsed).toBe(30);
    expect(v.sigmaDaily).toBeGreaterThan(0.028);
    expect(v.sigmaDaily).toBeLessThan(0.034);
    expect(v.sigmaAnnual).toBeCloseTo(v.sigmaDaily * Math.sqrt(365), 10);
    expect(v.sigmaAnnual).toBeGreaterThan(0.53);
    expect(v.sigmaAnnual).toBeLessThan(0.65);
  });

  it("hourly fixture scales to a comparable daily σ", () => {
    const s = parseOhlcv(fixture("coingecko-onchain-ohlcv-hour-cbbtc-usdc.json"));
    expect(s.candles.length).toBe(720);
    const v = volatilityFromCandles(s.candles, "hour");
    expect(v.sigmaDaily).toBeGreaterThan(0.01);
    expect(v.sigmaDaily).toBeLessThan(0.08);
  });

  it("synthetic alternating series has a known σ", () => {
    // closes alternate ×e^0.01 and ×e^-0.01 → returns ±0.01
    const closes = [100];
    for (let i = 0; i < 100; i += 1) closes.push(closes[i]! * Math.exp(i % 2 === 0 ? 0.01 : -0.01));
    const candles: Candle[] = closes.map((c, i) => ({ t: i * 3600, o: c, h: c, l: c, c, v: 0 }));
    const v = volatilityFromCandles(candles.reverse(), "hour");
    const expected = stdev(Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? 0.01 : -0.01)));
    expect(v.sigmaPerCandle).toBeCloseTo(expected, 12);
    expect(v.sigmaDaily).toBeCloseTo(expected * Math.sqrt(24), 12);
  });

  it("constant price → σ 0; empty → 0", () => {
    const flat: Candle[] = [1, 2, 3].map((t) => ({ t, o: 5, h: 5, l: 5, c: 5, v: 1 }));
    expect(volatilityFromCandles(flat, "day").sigmaDaily).toBe(0);
    expect(volatilityFromCandles([], "day").sigmaDaily).toBe(0);
  });
});

describe("width ↔ days", () => {
  it("matches the SPEC examples at σ 3.1 %", () => {
    expect(expectedDaysInRange(0.05, 0.031)).toBeCloseTo(2.6, 1);
    expect(expectedDaysInRange(0.1, 0.031)).toBeCloseTo(10.4, 1);
    expect(expectedDaysInRange(0.2, 0.031)).toBeCloseTo(41.6, 1);
  });
  it("is an inverse pair", () => {
    const w = halfWidthForTargetDays(7, 0.031);
    expect(expectedDaysInRange(w, 0.031)).toBeCloseTo(7, 10);
    expect(logToWidthPct(widthPctToLog(12))).toBeCloseTo(12, 10);
  });
  it("guards against zero inputs", () => {
    expect(expectedDaysInRange(0.1, 0)).toBe(0);
    expect(halfWidthForTargetDays(0, 0.03)).toBe(0);
  });
});

describe("range snapping", () => {
  it("snaps outward to tick spacing 4 and stays symmetric-ish", () => {
    const r = rangeFromHalfWidth({ price: PRICE, halfWidthLog: 0.1, tickSpacing: 4, decimalsA: 8, decimalsB: 6 });
    expect(r.tickLower % 4).toBe(0);
    expect(r.tickUpper % 4).toBe(0);
    expect(r.lowerPrice).toBeLessThanOrEqual(r.idealLower * 1.0000001);
    expect(r.upperPrice).toBeGreaterThanOrEqual(r.idealUpper * 0.9999999);
    expect(r.effectiveHalfWidthLog).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(r.effectiveHalfWidthLog).toBeLessThan(0.1 + 0.001);
  });
  it("works for wide tick spacing (128) and rejects bad input", () => {
    const r = rangeFromHalfWidth({ price: 150, halfWidthLog: 0.01, tickSpacing: 128, decimalsA: 9, decimalsB: 6 });
    expect(r.tickUpper - r.tickLower).toBeGreaterThanOrEqual(128);
    expect(() => rangeFromHalfWidth({ price: 0, halfWidthLog: 0.1, tickSpacing: 4, decimalsA: 8, decimalsB: 6 })).toThrow();
  });
});

describe("edge proximity", () => {
  it("centre, near edge, outside", () => {
    expect(edgeProximity(100, 90, 100 * 100 / 90).d).toBeCloseTo(1, 6);
    const near = edgeProximity(91, 90, 111.11);
    expect(near.nearEdge).toBe(true);
    expect(near.nearestEdge).toBe("lower");
    const out = edgeProximity(120, 90, 111.11);
    expect(out.status).toBe("above-range");
    expect(out.nearEdge).toBe(false);
    expect(out.d).toBeLessThan(0);
  });
});

describe("liquidity, fees, IL", () => {
  const r = rangeFromHalfWidth({ price: PRICE, halfWidthLog: 0.1, tickSpacing: 4, decimalsA: 8, decimalsB: 6 });

  it("positionFromUsd splits a USD amount and values back to it", () => {
    const p = positionFromUsd({ amountUsd: 1000, sqrtPrice: SQRT_PRICE, tickLower: r.tickLower, tickUpper: r.tickUpper, decimalsA: 8, decimalsB: 6, priceAUsd: PRICE, priceBUsd: 1 });
    expect(p.liquidity > 0n).toBe(true);
    expect(p.valueUsd).toBeGreaterThan(995);
    expect(p.valueUsd).toBeLessThanOrEqual(1000.01);
    // a symmetric log range around the current price is ~50/50 in value
    expect((p.amountA * PRICE) / p.valueUsd).toBeGreaterThan(0.4);
    expect((p.amountA * PRICE) / p.valueUsd).toBeLessThan(0.6);
  });

  it("single-sided range below price holds only token B", () => {
    const lowR = rangeFromHalfWidth({ price: PRICE * 0.7, halfWidthLog: 0.05, tickSpacing: 4, decimalsA: 8, decimalsB: 6 });
    const p = positionFromUsd({ amountUsd: 500, sqrtPrice: SQRT_PRICE, tickLower: lowR.tickLower, tickUpper: lowR.tickUpper, decimalsA: 8, decimalsB: 6, priceAUsd: PRICE, priceBUsd: 1 });
    expect(p.amountA).toBe(0);
    expect(p.amountB).toBeGreaterThan(499);
  });

  it("positionFromAmounts takes the binding side", () => {
    const p = positionFromAmounts({ amountA: 0.01, amountB: 100000, sqrtPrice: SQRT_PRICE, tickLower: r.tickLower, tickUpper: r.tickUpper, decimalsA: 8, decimalsB: 6, priceAUsd: PRICE, priceBUsd: 1 });
    expect(p.amountA).toBeCloseTo(0.01, 6);
    expect(p.amountB).toBeLessThan(1000);
  });

  it("fee estimate follows the SPEC formula", () => {
    const f = estimateFees({ volume24hUsd: 30_380_271, feeRate: 0.0004, liquidityPos: 1_000n, liquidityActive: 99_000n, positionValueUsd: 1000 });
    expect(f.poolFees24hUsd).toBeCloseTo(12152.1, 0);
    expect(f.share).toBeCloseTo(0.01, 9);
    expect(f.feesPerDayUsd).toBeCloseTo(121.52, 1);
    expect(f.feeAprPct).toBeCloseTo((121.52 * 365 * 100) / 1000, -1);
    expect(f.assumptions.length).toBeGreaterThan(0);
    expect(poolFeeAprPct(30_380_271, 0.0004, 2_866_871)).toBeCloseTo(154.7, 0);
  });

  it("IL scenarios: below range = 100 % token A, above = 100 % token B, LP ≤ hold", () => {
    const p = positionFromUsd({ amountUsd: 1000, sqrtPrice: SQRT_PRICE, tickLower: r.tickLower, tickUpper: r.tickUpper, decimalsA: 8, decimalsB: 6, priceAUsd: PRICE, priceBUsd: 1 });
    const s = impermanentLossScenarios({ liquidity: p.liquidity, tickLower: r.tickLower, tickUpper: r.tickUpper, price: PRICE, initialAmountA: p.amountA, initialAmountB: p.amountB, decimalsA: 8, decimalsB: 6, priceBUsd: 1, symbolA: "cbBTC", symbolB: "USDC" });
    expect(s.scenarios).toHaveLength(6);
    const m20 = s.scenarios.find((x) => x.label === "-20 %")!;
    const p20 = s.scenarios.find((x) => x.label === "+20 %")!;
    expect(m20.composition).toBe("100 % cbBTC");
    expect(p20.composition).toBe("100 % USDC");
    for (const sc of s.scenarios) expect(sc.vsHoldUsd).toBeLessThanOrEqual(0.01);
    expect(m20.vsHoldPct).toBeLessThan(-1);
  });
});

describe("backtest", () => {
  const s = parseOhlcv(fixture("coingecko-onchain-ohlcv-hour-cbbtc-usdc.json"));
  it("runs on 720 hourly candles and reports both strategies", () => {
    const b = backtestRange({ candles: s.candles, halfWidthLog: 0.1, tickSpacing: 4, decimalsA: 8, decimalsB: 6, feeRate: 0.0004, depositUsd: 1000, liquidityShare: 0.001, priceBUsd: 1 });
    expect(b.hours).toBe(720);
    expect(b.static.inRangeShare).toBeGreaterThan(0);
    expect(b.static.inRangeShare).toBeLessThanOrEqual(1);
    expect(b.recentre.inRangeShare).toBeGreaterThanOrEqual(b.static.inRangeShare);
    expect(b.static.estFeesUsd).toBeGreaterThan(0);
    expect(b.assumptions.length).toBeGreaterThan(2);
  });
  it("a wider range stays in range at least as long", () => {
    const narrow = backtestRange({ candles: s.candles, halfWidthLog: 0.03, tickSpacing: 4, decimalsA: 8, decimalsB: 6, feeRate: 0.0004, depositUsd: 1000, liquidityShare: 0.001, priceBUsd: 1 });
    const wide = backtestRange({ candles: s.candles, halfWidthLog: 0.3, tickSpacing: 4, decimalsA: 8, decimalsB: 6, feeRate: 0.0004, depositUsd: 1000, liquidityShare: 0.001, priceBUsd: 1 });
    expect(wide.static.inRangeShare).toBeGreaterThanOrEqual(narrow.static.inRangeShare);
    expect(wide.recentre.rebalances).toBeLessThanOrEqual(narrow.recentre.rebalances);
  });
  it("flat synthetic series: always in range, fees = Σ v·fee·share, no loss", () => {
    const candles: Candle[] = Array.from({ length: 48 }, (_, i) => ({ t: i * 3600, o: 100, h: 100, l: 100, c: 100, v: 1000 }));
    const b = backtestRange({ candles, halfWidthLog: 0.05, tickSpacing: 4, decimalsA: 9, decimalsB: 6, feeRate: 0.003, depositUsd: 1000, liquidityShare: 0.1, priceBUsd: 1 });
    expect(b.static.inRangeShare).toBe(1);
    expect(b.static.estFeesUsd).toBeCloseTo(48 * 1000 * 0.003 * 0.1, 9);
    expect(b.recentre.rebalances).toBe(0);
    expect(Math.abs(b.static.endValueUsd - b.holdEndValueUsd)).toBeLessThan(1);
  });
  it("rejects fewer than 2 candles", () => {
    expect(() => backtestRange({ candles: [], halfWidthLog: 0.1, tickSpacing: 4, decimalsA: 8, decimalsB: 6, feeRate: 0.0004, depositUsd: 1000, liquidityShare: 0.001, priceBUsd: 1 })).toThrow();
  });
});
