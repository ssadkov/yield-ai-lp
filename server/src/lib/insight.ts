import { liquidityShare, pegEntry, type Source } from "@yield-ai-lp/core";
import type { Deps } from "./deps";
import { HttpError } from "./http";
import { TTL } from "./cache";
import { cgPool } from "./pool";
import { loadHistory } from "./history";
import { loadWalletPositions, viewPositions } from "./positions";

/**
 * "Why did it move?" (CoinGecko pool price change, the underlying coin's 24 h change, large recent
 * trades) and a 24 h range-health card (hours in range, fee estimate vs a full-day projection).
 */
export async function positionInsight(deps: Deps, owner: string, positionMint: string) {
  const loaded = await loadWalletPositions(deps, owner);
  const lp = loaded.find((p) => p.nft.mint === positionMint);
  if (!lp) throw new HttpError(404, "Position not found in this wallet");
  const { positions, sources } = await viewPositions(deps, owner, [lp]);
  const view = positions[0]!;
  const pool = view.pool;
  const out: Source[] = [...sources];

  const market = await cgPool(deps, pool);
  out.push(market.source);
  const m = market.ok ? market.data : null;

  // Underlying coin (e.g. bitcoin for cbBTC) from the peg map, else CoinGecko's own coin id.
  const peg = pegEntry(view.tokenA.mint);
  const coinId =
    peg && peg.target.kind === "coin"
      ? peg.target.coingeckoId
      : m?.baseMint === view.tokenA.mint
        ? (m?.baseCoinGeckoId ?? null)
        : (m?.quoteCoinGeckoId ?? null);
  let coin: { id: string; change24hPct: number | null; priceUsd: number } | null = null;
  if (coinId) {
    const sp = await deps.cache.memo(`cg:simple:${coinId}`, 60_000, () => deps.cg.simplePrice([coinId]), (x) => x.ok);
    out.push(sp.source);
    const row = sp.ok ? sp.data[coinId] : undefined;
    if (row) coin = { id: coinId, change24hPct: row.usd24hChange, priceUsd: row.usd };
  }

  const trades = await deps.cache.memo(`cg:trades:${pool}`, TTL.pool, () => deps.cg.trades(pool, 10_000), (x) => x.ok);
  out.push(trades.source);
  const largeTrades = trades.ok
    ? [...trades.data]
        .sort((a, b) => b.volumeUsd - a.volumeUsd)
        .slice(0, 5)
        .map((t) => ({ time: t.time, kind: t.kind, volumeUsd: t.volumeUsd, txHash: t.txHash }))
    : [];

  let health: null | {
    hours: number;
    inRangeHours: number;
    inRangeShare: number;
    feesEst24hUsd: number;
    projection24hUsd: number;
    method: string;
  } = null;
  try {
    const h = await loadHistory(deps, pool, view.tokenA.mint, "hour", 2 * 86400);
    out.push(h.source);
    const last = h.candles.slice(-24);
    const share = liquidityShare(lp.position.liquidity, lp.whirlpool.data.liquidity);
    const feeRate = lp.whirlpool.data.feeRate / 1_000_000;
    const inside = last.filter((c) => c.c >= view.lowerPrice && c.c <= view.upperPrice);
    health = {
      hours: last.length,
      inRangeHours: inside.length,
      inRangeShare: last.length ? inside.length / last.length : 0,
      feesEst24hUsd: inside.reduce((s, c) => s + c.v * feeRate * share, 0),
      projection24hUsd: last.reduce((s, c) => s + c.v * feeRate * share, 0),
      method:
        "Hourly CoinGecko closes inside your range; fees = in-range hourly USD volume × fee rate × your current liquidity share. Projection = the same if every hour had been in range. Estimate.",
    };
  } catch {
    health = null;
  }

  const ch24 = m?.priceChangePct.h24;
  let moveText: string | null = null;
  if (ch24 !== undefined) {
    moveText = `${view.label} ${ch24 >= 0 ? "+" : ""}${ch24.toFixed(1)} % in 24 h`;
    if (coin && coin.change24hPct !== null) moveText += `; ${coin.id} ${coin.change24hPct >= 0 ? "+" : ""}${coin.change24hPct.toFixed(1)} %`;
    if (largeTrades[0]) moveText += `; largest recent trade $${Math.round(largeTrades[0].volumeUsd).toLocaleString("en-US")} (${largeTrades[0].kind})`;
  }

  return {
    body: { positionMint, pool, moved: { text: moveText, poolPriceChangePct: m?.priceChangePct ?? null, coin, largeTrades }, health },
    sources: out,
  };
}
