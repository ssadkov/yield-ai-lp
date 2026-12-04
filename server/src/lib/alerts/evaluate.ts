import { ALERT_DEFAULTS } from "@yield-ai-lp/core";
import type { AlertKind, AlertSettings, AlertState } from "./store";

export interface PositionSnapshot {
  positionMint: string;
  pool: string;
  label: string;
  symbolA: string;
  symbolB: string;
  status: "in-range" | "below-range" | "above-range";
  nearEdge: boolean;
  nearestEdge: "lower" | "upper";
  toLowerPct: number;
  toUpperPct: number;
  price: number;
  lowerPrice: number;
  upperPrice: number;
}

export interface PoolSignals {
  /** Realised daily σ of the last 24 h vs the 30-day planning σ (CoinGecko hourly OHLCV). */
  recentSigmaDaily?: number;
  planSigmaDaily?: number;
  /** CoinGecko h6 volume × 4 / h24 volume. */
  volumeTrend?: number | null;
}

export interface PegSignal {
  mint: string;
  symbol: string;
  /** (token price / target price − 1) × 100 */
  deviationPct: number;
  targetLabel: string;
}

export interface AlertEvent {
  kind: AlertKind;
  subject: string;
  title: string;
  body: string;
  url: string;
  positionMint?: string;
}

export const DEFAULT_SETTINGS: AlertSettings = {
  nearEdgeThreshold: ALERT_DEFAULTS.nearEdgeThreshold,
  pegDeviationPct: ALERT_DEFAULTS.pegDeviationPct,
  quietHours: null,
  kinds: ["near-edge", "out-of-range", "back-in-range", "peg", "vol-spike", "fee-drop"],
};

export function positionUrl(mint: string, action?: "rebalance") {
  return `yieldailp://position/${mint}${action ? `?action=${action}` : ""}`;
}

function inQuietHours(settings: AlertSettings, now: Date): boolean {
  const q = settings.quietHours;
  if (!q) return false;
  const local = new Date(now.getTime() + q.tzOffsetMinutes * 60_000);
  const h = local.getUTCHours();
  return q.startHour <= q.endHour ? h >= q.startHour && h < q.endHour : h >= q.startHour || h < q.endHour;
}

const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)} %`;

/**
 * Decide which alerts to send for one subscription. Pure: state in, events + next state out.
 * Out-of-range / back-in-range fire on transitions; the others on a cooldown per (subject, kind).
 */
export function evaluateAlerts(params: {
  settings: AlertSettings;
  positions: PositionSnapshot[];
  pools: Record<string, PoolSignals>;
  pegs: PegSignal[];
  state: AlertState;
  now: Date;
  cooldownMinutes?: number;
  volSpikeRatio?: number;
  feeDropRatio?: number;
}): { events: AlertEvent[]; state: AlertState } {
  const { settings, now } = params;
  const cooldownMs = (params.cooldownMinutes ?? ALERT_DEFAULTS.cooldownMinutes) * 60_000;
  const spike = params.volSpikeRatio ?? ALERT_DEFAULTS.volSpikeRatio;
  const feeDrop = params.feeDropRatio ?? ALERT_DEFAULTS.feeDropRatio;
  const want = new Set(settings.kinds);
  const quiet = inQuietHours(settings, now);
  const state: AlertState = { status: { ...params.state.status }, sent: { ...params.state.sent } };
  const events: AlertEvent[] = [];

  const coolOk = (subject: string, kind: AlertKind) => {
    const last = state.sent[`${subject}:${kind}`];
    return !last || now.getTime() - Date.parse(last) >= cooldownMs;
  };
  const emit = (e: AlertEvent, opts: { transition?: boolean } = {}) => {
    if (!want.has(e.kind)) return;
    if (quiet && e.kind !== "out-of-range") return;
    if (!opts.transition && !coolOk(e.subject, e.kind)) return;
    state.sent[`${e.subject}:${e.kind}`] = now.toISOString();
    events.push(e);
  };

  for (const p of params.positions) {
    const prev = state.status[p.positionMint];
    state.status[p.positionMint] = p.status;
    const out = p.status !== "in-range";
    if (out && prev !== p.status) {
      const all = p.status === "below-range" ? p.symbolA : p.symbolB;
      emit(
        {
          kind: "out-of-range",
          subject: p.positionMint,
          title: `${p.label} left your range`,
          body: `Price ${p.price.toPrecision(6)} is ${p.status === "below-range" ? "below" : "above"} your range. Your position is now 100 % ${all} and earns no fees. Tap to rebalance.`,
          url: positionUrl(p.positionMint, "rebalance"),
          positionMint: p.positionMint,
        },
        { transition: true }
      );
    } else if (!out && prev && prev !== "in-range") {
      emit(
        {
          kind: "back-in-range",
          subject: p.positionMint,
          title: `${p.label} is back in range`,
          body: `Price ${p.price.toPrecision(6)} is inside your range again and earning fees.`,
          url: positionUrl(p.positionMint),
          positionMint: p.positionMint,
        },
        { transition: true }
      );
    } else if (!out && p.nearEdge) {
      const move = p.nearestEdge === "lower" ? p.toLowerPct : p.toUpperPct;
      emit({
        kind: "near-edge",
        subject: p.positionMint,
        title: `${p.label} is near the ${p.nearestEdge} edge`,
        body: `A ${pct(move)} move takes it out of range (then 100 % ${p.nearestEdge === "lower" ? p.symbolA : p.symbolB}). Tap to review a rebalance.`,
        url: positionUrl(p.positionMint, "rebalance"),
        positionMint: p.positionMint,
      });
    }
  }

  const poolsWithPositions = new Map<string, PositionSnapshot>();
  for (const p of params.positions) if (!poolsWithPositions.has(p.pool)) poolsWithPositions.set(p.pool, p);
  for (const [pool, p] of poolsWithPositions) {
    const s = params.pools[pool];
    if (!s) continue;
    if (s.recentSigmaDaily && s.planSigmaDaily && s.recentSigmaDaily / s.planSigmaDaily >= spike) {
      emit({
        kind: "vol-spike",
        subject: pool,
        title: `${p.label}: volatility spike`,
        body: `Price swings in the last 24 h are ${(s.recentSigmaDaily / s.planSigmaDaily).toFixed(1)}× the 30-day level (CoinGecko). A wider range may stay in range longer.`,
        url: positionUrl(p.positionMint, "rebalance"),
        positionMint: p.positionMint,
      });
    }
    if (typeof s.volumeTrend === "number" && s.volumeTrend < feeDrop) {
      emit({
        kind: "fee-drop",
        subject: pool,
        title: `${p.label}: trading volume dropped`,
        body: `The last 6 h volume runs at ${(s.volumeTrend * 100).toFixed(0)} % of the 24 h pace (CoinGecko), so fee income is lower right now.`,
        url: positionUrl(p.positionMint),
        positionMint: p.positionMint,
      });
    }
  }

  for (const g of params.pegs) {
    if (Math.abs(g.deviationPct) >= settings.pegDeviationPct) {
      emit({
        kind: "peg",
        subject: g.mint,
        title: `${g.symbol} is off its peg`,
        body: `${g.symbol} trades ${pct(g.deviationPct)} vs ${g.targetLabel} (CoinGecko).`,
        url: "yieldailp://positions",
      });
    }
  }
  return { events, state };
}
