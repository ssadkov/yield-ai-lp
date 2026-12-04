import { address, type Address } from "@solana/kit";
import {
  fetchAllMaybePosition,
  fetchAllMaybeTickArray,
  fetchAllMaybeWhirlpool,
  getTickArrayAddress,
  type Position,
  type TickArray,
  type Whirlpool,
} from "@orca-so/whirlpools-client";
import {
  collectFeesQuote,
  decreaseLiquidityQuote,
  getTickArrayStartTickIndex,
  getTickIndexInArray,
  sqrtPriceToPrice,
  tickIndexToPrice,
} from "@orca-so/whirlpools-core";
import { ALERT_DEFAULTS, edgeProximity, rawToUi, WHIRLPOOL_PROGRAM_ID, type EdgeProximity, type Source } from "@yield-ai-lp/core";
import type { Deps } from "./deps";
import { HttpError } from "./http";
import { cgPool, cgPrices, loadMints, shortMint } from "./pool";
import { kitRpc, positionPda, walletNfts, type KitRpc, type WalletNft } from "./solana";

export interface PositionView {
  positionMint: string;
  positionAddress: string;
  tokenAccount: string;
  tokenProgram: string;
  pool: string;
  label: string;
  tokenA: { mint: string; symbol: string; decimals: number; priceUsd: number | null; amount: number; valueUsd: number | null };
  tokenB: { mint: string; symbol: string; decimals: number; priceUsd: number | null; amount: number; valueUsd: number | null };
  liquidity: string;
  tickLower: number;
  tickUpper: number;
  tickCurrent: number;
  tickSpacing: number;
  feeRate: number;
  price: number;
  lowerPrice: number;
  upperPrice: number;
  status: EdgeProximity["status"];
  edge: EdgeProximity;
  fees: { feeOwedARaw: string; feeOwedBRaw: string; feeA: number; feeB: number; valueUsd: number | null; live: boolean };
  rewardMints: string[];
  valueUsd: number | null;
  riskLine: string;
}

export interface LoadedPosition {
  nft: WalletNft;
  pda: Address;
  position: Position;
  whirlpool: { address: Address; data: Whirlpool };
  lowerTick: TickArray["ticks"][number] | null;
  upperTick: TickArray["ticks"][number] | null;
}

async function tickArrayAddr(pool: Address, tickIndex: number, spacing: number) {
  const start = getTickArrayStartTickIndex(tickIndex, spacing);
  const [a] = await getTickArrayAddress(pool, start);
  return { start, a };
}

/** Decode the wallet's Whirlpool positions (any pool) with their pools and boundary ticks. */
export async function loadWalletPositions(deps: Deps, owner: string, rpc: KitRpc = kitRpc(deps)): Promise<LoadedPosition[]> {
  let nfts: WalletNft[];
  try {
    nfts = await walletNfts(deps, owner);
  } catch {
    throw new HttpError(502, "Solana RPC unavailable");
  }
  if (nfts.length === 0) return [];
  const pdas = await Promise.all(nfts.map((n) => positionPda(n.mint)));
  const maybe = await fetchAllMaybePosition(rpc, pdas);
  const found = maybe
    .map((m, i) => ({ m, nft: nfts[i]!, pda: pdas[i]! }))
    .filter((x) => x.m.exists && x.m.programAddress === WHIRLPOOL_PROGRAM_ID) as Array<{ m: { data: Position }; nft: WalletNft; pda: Address }>;
  if (found.length === 0) return [];
  const poolAddrs = Array.from(new Set(found.map((f) => f.m.data.whirlpool)));
  const pools = await fetchAllMaybeWhirlpool(rpc, poolAddrs);
  const poolMap = new Map<string, Whirlpool>();
  pools.forEach((p, i) => {
    if (p.exists && p.programAddress === WHIRLPOOL_PROGRAM_ID) poolMap.set(poolAddrs[i]!, p.data);
  });

  const withPool = found.filter((f) => poolMap.has(f.m.data.whirlpool));
  const tickReqs = await Promise.all(
    withPool.map(async (f) => {
      const w = poolMap.get(f.m.data.whirlpool)!;
      const lo = await tickArrayAddr(f.m.data.whirlpool, f.m.data.tickLowerIndex, w.tickSpacing);
      const hi = await tickArrayAddr(f.m.data.whirlpool, f.m.data.tickUpperIndex, w.tickSpacing);
      return { lo, hi };
    })
  );
  const uniqTA = Array.from(new Set(tickReqs.flatMap((t) => [t.lo.a, t.hi.a])));
  const tas = uniqTA.length ? await fetchAllMaybeTickArray(rpc, uniqTA) : [];
  const taMap = new Map<string, TickArray>();
  tas.forEach((t, i) => {
    if (t.exists) taMap.set(uniqTA[i]!, t.data as TickArray);
  });

  return withPool.map((f, i) => {
    const w = poolMap.get(f.m.data.whirlpool)!;
    const { lo, hi } = tickReqs[i]!;
    const lowerArr = taMap.get(lo.a);
    const upperArr = taMap.get(hi.a);
    return {
      nft: f.nft,
      pda: f.pda,
      position: f.m.data,
      whirlpool: { address: f.m.data.whirlpool, data: w },
      lowerTick: lowerArr ? lowerArr.ticks[getTickIndexInArray(f.m.data.tickLowerIndex, lo.start, w.tickSpacing)] ?? null : null,
      upperTick: upperArr ? upperArr.ticks[getTickIndexInArray(f.m.data.tickUpperIndex, hi.start, w.tickSpacing)] ?? null : null,
    };
  });
}

/** Live fees owed (fee growth inside the range), falling back to the stored counters. */
export function feesOwed(p: LoadedPosition): { a: bigint; b: bigint; live: boolean } {
  if (p.lowerTick && p.upperTick) {
    try {
      const q = collectFeesQuote(p.whirlpool.data, p.position, p.lowerTick, p.upperTick);
      return { a: q.feeOwedA, b: q.feeOwedB, live: true };
    } catch {
      /* fall through */
    }
  }
  return { a: p.position.feeOwedA, b: p.position.feeOwedB, live: false };
}

export async function viewPositions(deps: Deps, owner: string, loaded: LoadedPosition[], nearEdgeThreshold: number = ALERT_DEFAULTS.nearEdgeThreshold) {
  const sources: Source[] = [{ kind: "onchain", label: "Wallet position NFTs, Whirlpool positions and pools", ref: owner, asOf: deps.now().toISOString() }];
  if (loaded.length === 0) return { positions: [] as PositionView[], sources };
  const mintList = Array.from(new Set(loaded.flatMap((p) => [p.whirlpool.data.tokenMintA, p.whirlpool.data.tokenMintB])));
  const [mints, prices] = await Promise.all([loadMints(deps, mintList), cgPrices(deps, mintList)]);
  sources.push(prices.source);
  // Symbols from CoinGecko pool data (cached per pool).
  const poolAddrs = Array.from(new Set(loaded.map((p) => p.whirlpool.address as string)));
  const markets = await Promise.all(poolAddrs.map((a) => cgPool(deps, a)));
  const symbols: Record<string, string> = {};
  markets.forEach((m) => {
    if (!m.ok) return;
    if (m.data.baseSymbol) symbols[m.data.baseMint] = m.data.baseSymbol;
    if (m.data.quoteSymbol) symbols[m.data.quoteMint] = m.data.quoteSymbol;
  });

  const positions = loaded.map((p): PositionView => {
    const w = p.whirlpool.data;
    const da = mints[w.tokenMintA]?.decimals ?? 0;
    const db = mints[w.tokenMintB]?.decimals ?? 0;
    const pa = prices.ok ? prices.data[w.tokenMintA] ?? null : null;
    const pb = prices.ok ? prices.data[w.tokenMintB] ?? null : null;
    const sa = symbols[w.tokenMintA] ?? shortMint(w.tokenMintA);
    const sb = symbols[w.tokenMintB] ?? shortMint(w.tokenMintB);
    let amtA = 0n;
    let amtB = 0n;
    if (p.position.liquidity > 0n) {
      const q = decreaseLiquidityQuote(p.position.liquidity, 0, w.sqrtPrice, p.position.tickLowerIndex, p.position.tickUpperIndex);
      amtA = q.tokenEstA;
      amtB = q.tokenEstB;
    }
    const amountA = rawToUi(amtA, da);
    const amountB = rawToUi(amtB, db);
    const fees = feesOwed(p);
    const feeA = rawToUi(fees.a, da);
    const feeB = rawToUi(fees.b, db);
    const price = sqrtPriceToPrice(w.sqrtPrice, da, db);
    const lowerPrice = tickIndexToPrice(p.position.tickLowerIndex, da, db);
    const upperPrice = tickIndexToPrice(p.position.tickUpperIndex, da, db);
    const edge = edgeProximity(price, lowerPrice, upperPrice, nearEdgeThreshold);
    const valueA = pa === null ? null : amountA * pa;
    const valueB = pb === null ? null : amountB * pb;
    const feesUsd = pa === null || pb === null ? null : feeA * pa + feeB * pb;
    const riskLine =
      edge.status === "below-range"
        ? `Price is below your range: the position is 100 % ${sa} and earns no fees.`
        : edge.status === "above-range"
          ? `Price is above your range: the position is 100 % ${sb} and earns no fees.`
          : edge.nearEdge
            ? `Price is near the ${edge.nearestEdge} edge (${edge.nearestEdge === "lower" ? edge.toLowerPct.toFixed(1) : `+${edge.toUpperPct.toFixed(1)}`} % away). Below the range it becomes 100 % ${sa}; above, 100 % ${sb}.`
            : `In range. Below ${lowerPrice.toPrecision(6)} it becomes 100 % ${sa}; above ${upperPrice.toPrecision(6)}, 100 % ${sb}.`;
    return {
      positionMint: p.nft.mint,
      positionAddress: p.pda,
      tokenAccount: p.nft.tokenAccount,
      tokenProgram: p.nft.tokenProgram,
      pool: p.whirlpool.address,
      label: `${sa}/${sb}`,
      tokenA: { mint: w.tokenMintA, symbol: sa, decimals: da, priceUsd: pa, amount: amountA, valueUsd: valueA },
      tokenB: { mint: w.tokenMintB, symbol: sb, decimals: db, priceUsd: pb, amount: amountB, valueUsd: valueB },
      liquidity: p.position.liquidity.toString(),
      tickLower: p.position.tickLowerIndex,
      tickUpper: p.position.tickUpperIndex,
      tickCurrent: w.tickCurrentIndex,
      tickSpacing: w.tickSpacing,
      feeRate: w.feeRate / 1_000_000,
      price,
      lowerPrice,
      upperPrice,
      status: edge.status,
      edge,
      fees: { feeOwedARaw: fees.a.toString(), feeOwedBRaw: fees.b.toString(), feeA, feeB, valueUsd: feesUsd, live: fees.live },
      rewardMints: w.rewardInfos.map((r) => r.mint as string).filter((m) => m !== "11111111111111111111111111111111"),
      valueUsd: valueA === null || valueB === null ? null : valueA + valueB + (feesUsd ?? 0),
      riskLine,
    };
  });
  positions.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  return { positions, sources };
}

export function asAddress(v: string): Address {
  return address(v);
}
