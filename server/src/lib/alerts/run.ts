import { PEG_MAP, pegEntry, volatilityFromCandles } from "@yield-ai-lp/core";
import type { Deps } from "../deps";
import { cgPool } from "../pool";
import { loadHistory } from "../history";
import { loadWalletPositions, viewPositions } from "../positions";
import { evaluateAlerts, type PegSignal, type PoolSignals, type PositionSnapshot } from "./evaluate";
import { sendPush, type PushMessage } from "./push";
import type { AlertStore } from "./store";

async function poolSignals(deps: Deps, pool: string, mintA: string): Promise<PoolSignals> {
  const out: PoolSignals = {};
  try {
    const h = await loadHistory(deps, pool, mintA, "hour", 30 * 86400);
    out.planSigmaDaily = volatilityFromCandles(h.candles, "hour").sigmaDaily;
    out.recentSigmaDaily = volatilityFromCandles(h.candles.slice(-25), "hour").sigmaDaily;
  } catch {
    /* CoinGecko history unavailable: no volatility alert this run */
  }
  const m = await cgPool(deps, pool);
  if (m.ok && m.data.volumeUsd.h24 && m.data.volumeUsd.h6 !== undefined) out.volumeTrend = (m.data.volumeUsd.h6 * 4) / m.data.volumeUsd.h24;
  return out;
}

/** Peg deviation for mapped tokens via CoinGecko simple/price (SPEC §4.1 #6). */
export async function pegSignals(deps: Deps, mints: string[]): Promise<PegSignal[]> {
  const entries = Array.from(new Set(mints))
    .map((m) => pegEntry(m))
    .filter((e): e is NonNullable<typeof e> => !!e)
    .filter((e) => e.target.kind !== "lst")
    .filter((e) => !(e.target.kind === "coin" && e.target.coingeckoId === e.coingeckoId));
  if (entries.length === 0) return [];
  const ids = new Set<string>();
  for (const e of entries) {
    ids.add(e.coingeckoId);
    if (e.target.kind === "coin") ids.add(e.target.coingeckoId);
  }
  const r = await deps.cache.memo(`cg:simple:${[...ids].sort().join(",")}`, 60_000, () => deps.cg.simplePrice([...ids]), (x) => x.ok);
  if (!r.ok) return [];
  return entries.flatMap((e) => {
    const p = r.data[e.coingeckoId]?.usd;
    const tgt = e.target;
    if (tgt.kind === "lst") return [];
    const t = tgt.kind === "usd" ? 1 : r.data[tgt.coingeckoId]?.usd;
    if (!p || !t) return [];
    return [{ mint: e.mint, symbol: e.symbol, deviationPct: (p / t - 1) * 100, targetLabel: tgt.kind === "usd" ? "$1" : tgt.coingeckoId }];
  });
}

export async function runAlerts(deps: Deps, store: AlertStore) {
  const subs = await store.listSubscriptions();
  const summary = { subscriptions: subs.length, events: 0, sent: 0, failed: 0, errors: 0, pegMapSize: PEG_MAP.length };
  const poolCache = new Map<string, Promise<PoolSignals>>();
  for (const sub of subs) {
    try {
      const loaded = await loadWalletPositions(deps, sub.owner);
      const { positions } = await viewPositions(deps, sub.owner, loaded, sub.settings.nearEdgeThreshold);
      const snaps: PositionSnapshot[] = positions.map((p) => ({
        positionMint: p.positionMint,
        pool: p.pool,
        label: p.label,
        symbolA: p.tokenA.symbol,
        symbolB: p.tokenB.symbol,
        status: p.status,
        nearEdge: p.edge.nearEdge,
        nearestEdge: p.edge.nearestEdge,
        toLowerPct: p.edge.toLowerPct,
        toUpperPct: p.edge.toUpperPct,
        price: p.price,
        lowerPrice: p.lowerPrice,
        upperPrice: p.upperPrice,
      }));
      const pools: Record<string, PoolSignals> = {};
      for (const p of positions) {
        if (!poolCache.has(p.pool)) poolCache.set(p.pool, poolSignals(deps, p.pool, p.tokenA.mint));
        pools[p.pool] = await poolCache.get(p.pool)!;
      }
      const pegs = await pegSignals(deps, positions.flatMap((p) => [p.tokenA.mint, p.tokenB.mint]));
      const state = await store.getState(sub.owner);
      const res = evaluateAlerts({ settings: sub.settings, positions: snaps, pools, pegs, state, now: deps.now() });
      summary.events += res.events.length;
      if (res.events.length) {
        const msgs: PushMessage[] = res.events.map((e) => ({
          to: sub.expoPushToken,
          title: e.title,
          body: e.body,
          data: { url: e.url, kind: e.kind, positionMint: e.positionMint },
          sound: "default",
          priority: e.kind === "out-of-range" ? "high" : "default",
          channelId: "alerts",
        }));
        const r = await sendPush(msgs, deps.fetch);
        summary.sent += r.sent;
        summary.failed += r.failed;
      }
      await store.setState(sub.owner, res.state);
    } catch {
      summary.errors += 1;
    }
  }
  return summary;
}
