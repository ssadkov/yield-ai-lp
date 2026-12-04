import { z } from "zod";
import {
  backtestRange,
  estimateFees,
  expectedDaysInRange,
  halfWidthForTargetDays,
  impermanentLossScenarios,
  isSolanaAddress,
  liquidityShare,
  logToWidthPct,
  positionFromAmounts,
  positionFromUsd,
  rangeFromHalfWidth,
  widthPctToLog,
  type Source,
} from "@yield-ai-lp/core";
import type { Deps } from "./deps";
import { HttpError } from "./http";
import { loadPoolOverview, priceCheck, serialisePool } from "./pool";
import { loadHistory, volatilitySummary } from "./history";

const positive = z.number().finite().positive();

export const PlanInput = z
  .object({
    pool: z.string().refine(isSolanaAddress, "invalid pool address"),
    amountUsd: positive.max(1e9).optional(),
    amountA: positive.max(1e15).optional(),
    amountB: positive.max(1e15).optional(),
    widthPct: z.number().finite().min(0.05).max(500).optional(),
    targetDays: z.number().finite().min(0.1).max(365).optional(),
    windowDays: z.number().int().min(2).max(41).optional(),
    slippageBps: z.number().int().min(0).max(1000).optional(),
  })
  .strict()
  .refine((v) => v.amountUsd !== undefined || v.amountA !== undefined || v.amountB !== undefined, {
    message: "give amountUsd, amountA or amountB",
  })
  .refine((v) => !(v.widthPct !== undefined && v.targetDays !== undefined), {
    message: "give widthPct or targetDays, not both",
  });

export type PlanInputT = z.infer<typeof PlanInput>;

export function parsePlanInput(body: unknown): PlanInputT {
  const r = PlanInput.safeParse(body);
  if (!r.success) {
    throw new HttpError(400, "Invalid plan input", { issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
  }
  return r.data;
}

const fmt = (n: number, digits = 2) => n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
function fmtPrice(p: number) {
  if (p >= 1000) return fmt(p, 0);
  if (p >= 1) return fmt(p, 2);
  return p.toPrecision(4);
}

export async function buildPlan(deps: Deps, input: PlanInputT) {
  const overview = await loadPoolOverview(deps, input.pool);
  const { context: ctx, guard } = overview;
  if (guard.verdict === "blocked") {
    throw new HttpError(422, "This pool does not pass the pool guard", { guard });
  }
  if (!ctx.market.ok) {
    throw new HttpError(503, `The planner needs CoinGecko market data: ${ctx.market.message}`, { coingecko: { reason: ctx.market.reason } });
  }
  const market = ctx.market.data;
  const volume24h = market.volumeUsd.h24;
  if (volume24h === undefined) throw new HttpError(503, "CoinGecko returned no 24h volume for this pool");
  const { tokenA, tokenB, whirlpool: w } = ctx;
  if (tokenA.priceUsd === null || tokenB.priceUsd === null) {
    throw new HttpError(503, "CoinGecko USD prices for the pool tokens are unavailable");
  }

  const windowDays = input.windowDays ?? 30;
  const history = await loadHistory(deps, ctx.address, tokenA.mint, "hour", windowDays * 86400);
  const vol = volatilitySummary(history);
  if (!(vol.sigmaDaily > 0)) throw new HttpError(503, "Not enough price movement in the history to estimate volatility");

  const mode = input.widthPct !== undefined ? "width" : "targetDays";
  const targetDays = input.targetDays ?? 7;
  const halfWidthLog = input.widthPct !== undefined ? widthPctToLog(input.widthPct) : halfWidthForTargetDays(targetDays, vol.sigmaDaily);
  if (!(halfWidthLog > 0)) throw new HttpError(400, "Range width is zero");

  let range;
  try {
    range = rangeFromHalfWidth({ price: ctx.price, halfWidthLog, tickSpacing: w.tickSpacing, decimalsA: tokenA.decimals, decimalsB: tokenB.decimals });
  } catch (e) {
    throw new HttpError(400, e instanceof Error ? e.message : "invalid range");
  }

  const slippageBps = input.slippageBps ?? 50;
  let position;
  try {
    position =
      input.amountUsd !== undefined
        ? positionFromUsd({ amountUsd: input.amountUsd, sqrtPrice: w.sqrtPrice, tickLower: range.tickLower, tickUpper: range.tickUpper, decimalsA: tokenA.decimals, decimalsB: tokenB.decimals, priceAUsd: tokenA.priceUsd, priceBUsd: tokenB.priceUsd, slippageBps })
        : positionFromAmounts({ amountA: input.amountA, amountB: input.amountB, sqrtPrice: w.sqrtPrice, tickLower: range.tickLower, tickUpper: range.tickUpper, decimalsA: tokenA.decimals, decimalsB: tokenB.decimals, priceAUsd: tokenA.priceUsd, priceBUsd: tokenB.priceUsd, slippageBps });
  } catch (e) {
    throw new HttpError(400, e instanceof Error ? e.message : "could not size the position");
  }

  const fees = estimateFees({ volume24hUsd: volume24h, feeRate: w.feeRate, liquidityPos: position.liquidity, liquidityActive: w.liquidity, positionValueUsd: position.valueUsd });
  const days = expectedDaysInRange(range.effectiveHalfWidthLog, vol.sigmaDaily);
  const share = liquidityShare(position.liquidity, w.liquidity);

  let backtest = null;
  try {
    const bt = backtestRange({
      candles: history.candles,
      halfWidthLog: range.effectiveHalfWidthLog,
      tickSpacing: w.tickSpacing,
      decimalsA: tokenA.decimals,
      decimalsB: tokenB.decimals,
      feeRate: w.feeRate,
      depositUsd: position.valueUsd,
      liquidityShare: share,
      priceBUsd: tokenB.priceUsd,
    });
    backtest = { ...bt, from: bt.from ? new Date(bt.from * 1000).toISOString() : null, to: bt.to ? new Date(bt.to * 1000).toISOString() : null };
  } catch {
    backtest = null;
  }

  const scenarios = impermanentLossScenarios({
    liquidity: position.liquidity,
    tickLower: range.tickLower,
    tickUpper: range.tickUpper,
    price: ctx.price,
    initialAmountA: position.amountA,
    initialAmountB: position.amountB,
    decimalsA: tokenA.decimals,
    decimalsB: tokenB.decimals,
    priceBUsd: tokenB.priceUsd,
    symbolA: tokenA.symbol,
    symbolB: tokenB.symbol,
  });

  const A = tokenA.symbol;
  const B = tokenB.symbol;
  const risk = [
    `If ${A} falls below ${fmtPrice(range.lowerPrice)} ${B}, your position becomes 100 % ${A} and stops earning fees.`,
    `If ${A} rises above ${fmtPrice(range.upperPrice)} ${B}, your position becomes 100 % ${B} and stops earning fees.`,
    `Estimated fees (~$${fmt(fees.feesPerDayUsd)} per day) are not profit: at −20 % the position is worth $${fmt(scenarios.scenarios.find((s) => s.label === "-20 %")?.positionUsd ?? 0)} vs $${fmt(scenarios.scenarios.find((s) => s.label === "-20 %")?.holdUsd ?? 0)} if you just held.`,
    `Expected time in range is an estimate (~${fmt(days, 1)} days) from ${windowDays}-day CoinGecko volatility; price can leave the range in hours.`,
  ];

  const pc = priceCheck(ctx);
  if (pc?.text) risk.unshift(pc.text);

  const sources: Source[] = [
    ...overview.sources,
    history.source,
    { kind: "estimate", label: "Fee, time-in-range, backtest and scenario estimates (Yield AI LP math)", asOf: deps.now().toISOString() },
  ];

  return {
    body: {
      pool: serialisePool(ctx),
      guard,
      input: { ...input, mode, targetDays: mode === "targetDays" ? targetDays : undefined, slippageBps, windowDays },
      volatility: vol,
      range: {
        tickLower: range.tickLower,
        tickUpper: range.tickUpper,
        lowerPrice: range.lowerPrice,
        upperPrice: range.upperPrice,
        lowerPct: range.lowerPct,
        upperPct: range.upperPct,
        halfWidthLog: range.effectiveHalfWidthLog,
        widthPct: logToWidthPct(range.effectiveHalfWidthLog),
        method: range.method,
      },
      deposit: {
        amountA: position.amountA,
        amountB: position.amountB,
        amountARaw: position.amountARaw.toString(),
        amountBRaw: position.amountBRaw.toString(),
        maxARaw: position.maxARaw.toString(),
        maxBRaw: position.maxBRaw.toString(),
        liquidity: position.liquidity.toString(),
        valueUsd: position.valueUsd,
      },
      expectedDaysInRange: {
        days,
        label: "estimate",
        method: "E[T] ≈ (w / σ_daily)² for a random walk without drift; w = log half-width.",
      },
      fees: { ...fees, label: "estimate", market: { volume24hUsd: volume24h, feeRate: w.feeRate, liquidityActive: w.liquidity.toString(), share } },
      backtest,
      scenarios,
      risk,
      priceCheck: pc,
    },
    sources,
  };
}
