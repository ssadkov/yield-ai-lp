import {
  ALERT_DEFAULTS,
  fetchOrcaPoolStats,
  isSolanaAddress,
  NotFoundError,
  NotWhirlpoolError,
  poolFeeAprPct,
  poolGuard,
  tokenSafety,
  type CgResult,
  type MintAccount,
  type PoolGuardVerdict,
  type PoolMarket,
  type Source,
  type TokenSafety,
  type WhirlpoolAccount,
  type OrcaPoolStats,
  WHIRLPOOL_PROGRAM_ID,
} from "@yield-ai-lp/core";
import { sqrtPriceToPrice } from "@orca-so/whirlpools-core";
import type { Deps } from "./deps";
import { TTL } from "./cache";
import { HttpError } from "./http";

export interface PoolToken {
  mint: string;
  symbol: string;
  decimals: number;
  programId: string;
  /** USD price from CoinGecko (pool data, or onchain token price). null when unavailable. */
  priceUsd: number | null;
}

export interface PoolContext {
  address: string;
  whirlpool: WhirlpoolAccount;
  mints: Record<string, MintAccount>;
  tokenA: PoolToken;
  tokenB: PoolToken;
  /** Price of token A in token B from the on-chain sqrtPrice. */
  price: number;
  market: CgResult<PoolMarket>;
  sources: Source[];
}

export function shortMint(m: string): string {
  return `${m.slice(0, 4)}…${m.slice(-4)}`;
}

export function assertAddress(v: unknown, what = "address"): string {
  if (!isSolanaAddress(v)) throw new HttpError(400, `Invalid ${what}`);
  return v;
}

export async function loadWhirlpool(deps: Deps, address: string): Promise<WhirlpoolAccount> {
  try {
    // Pool state is short-lived; keep 15 s so a burst of calls shares one RPC read.
    return await deps.cache.memo(`wp:${address}`, 15_000, () => deps.reader.getWhirlpool(address));
  } catch (err) {
    if (err instanceof NotFoundError) throw new HttpError(404, "Pool account not found on-chain");
    if (err instanceof NotWhirlpoolError) throw new HttpError(422, "Not an Orca Whirlpool pool", { guard: "whirlpool-program" });
    throw new HttpError(502, "Solana RPC unavailable");
  }
}

export async function loadMints(deps: Deps, mints: string[]): Promise<Record<string, MintAccount>> {
  const key = `mints:${[...mints].sort().join(",")}`;
  try {
    return await deps.cache.memo(key, TTL.token, () => deps.reader.getMints(mints));
  } catch {
    throw new HttpError(502, "Solana RPC unavailable");
  }
}

export function cgPool(deps: Deps, address: string) {
  return deps.cache.memo(`cg:pool:${address}`, TTL.pool, () => deps.cg.pool(address), (r) => r.ok);
}

/** USD prices for mints from CoinGecko onchain token price (cached). */
export async function cgPrices(deps: Deps, mints: string[]): Promise<CgResult<Record<string, number>>> {
  const uniq = Array.from(new Set(mints)).sort();
  return deps.cache.memo(`cg:prices:${uniq.join(",")}`, TTL.prices, () => deps.cg.tokenPrices(uniq), (r) => r.ok);
}

/** On-chain pool state + CoinGecko market data for any Orca Whirlpool. */
export async function loadPoolContext(deps: Deps, address: string): Promise<PoolContext> {
  const whirlpool = await loadWhirlpool(deps, address);
  const [mints, market] = await Promise.all([
    loadMints(deps, [whirlpool.tokenMintA, whirlpool.tokenMintB]),
    cgPool(deps, address),
  ]);
  const ma = mints[whirlpool.tokenMintA];
  const mb = mints[whirlpool.tokenMintB];
  if (!ma || !mb) throw new HttpError(502, "Could not read the pool's token mints on-chain");

  const sym = (mint: string) => {
    if (!market.ok) return undefined;
    if (market.data.baseMint === mint) return market.data.baseSymbol;
    if (market.data.quoteMint === mint) return market.data.quoteSymbol;
    return undefined;
  };
  const usdFromMarket = (mint: string): number | null => {
    if (!market.ok) return null;
    if (market.data.baseMint === mint) return market.data.basePriceUsd;
    if (market.data.quoteMint === mint) return market.data.quotePriceUsd;
    return null;
  };
  let priceA = usdFromMarket(whirlpool.tokenMintA);
  let priceB = usdFromMarket(whirlpool.tokenMintB);
  const sources: Source[] = [
    { kind: "onchain", label: "Orca Whirlpool account (price, liquidity, fee rate, tick spacing)", ref: address, asOf: deps.now().toISOString() },
    market.source,
  ];
  if (priceA === null || priceB === null) {
    const p = await cgPrices(deps, [whirlpool.tokenMintA, whirlpool.tokenMintB]);
    if (p.ok) {
      priceA ??= p.data[whirlpool.tokenMintA] ?? null;
      priceB ??= p.data[whirlpool.tokenMintB] ?? null;
    }
    sources.push(p.source);
  }
  const tokenA: PoolToken = {
    mint: whirlpool.tokenMintA,
    symbol: sym(whirlpool.tokenMintA) ?? shortMint(whirlpool.tokenMintA),
    decimals: ma.decimals,
    programId: ma.programId,
    priceUsd: priceA,
  };
  const tokenB: PoolToken = {
    mint: whirlpool.tokenMintB,
    symbol: sym(whirlpool.tokenMintB) ?? shortMint(whirlpool.tokenMintB),
    decimals: mb.decimals,
    programId: mb.programId,
    priceUsd: priceB,
  };
  return {
    address,
    whirlpool,
    mints,
    tokenA,
    tokenB,
    price: sqrtPriceToPrice(whirlpool.sqrtPrice, ma.decimals, mb.decimals),
    market,
    sources,
  };
}

/** Token safety from CoinGecko token info (+ top holders on Analyst) and the on-chain mint. */
export async function loadTokenSafety(deps: Deps, mint: string, onchain?: MintAccount | null, symbol?: string): Promise<{ safety: TokenSafety; sources: Source[] }> {
  const [info, holders] = await Promise.all([
    deps.cache.memo(`cg:info:${mint}`, TTL.token, () => deps.cg.tokenInfo(mint), (r) => r.ok),
    deps.cache.memo(`cg:holders:${mint}`, TTL.token, () => deps.cg.topHolders(mint, 20), (r) => r.ok || r.reason === "needs-plan"),
  ]);
  const safety = tokenSafety({
    mint,
    symbol: symbol ?? (info.ok ? info.data.symbol : undefined),
    info: info.ok ? info.data : null,
    topHolders: holders.ok ? holders.data : holders.reason === "needs-plan" ? "needs-plan" : null,
    onchain: onchain ?? null,
  });
  const sources = [info.source];
  if (holders.ok) sources.push(holders.source);
  if (onchain) sources.push({ kind: "onchain", label: `Mint account ${symbol ?? ""}`.trim(), ref: mint, asOf: deps.now().toISOString() });
  return { safety, sources };
}

export interface PoolOverview {
  context: PoolContext;
  guard: PoolGuardVerdict;
  marketSummary: ReturnType<typeof marketSummary> | null;
  crossCheck: OrcaPoolStats | null;
  sources: Source[];
}

export function marketSummary(m: PoolMarket, feeRate: number) {
  const v24 = m.volumeUsd.h24 ?? null;
  const v6 = m.volumeUsd.h6 ?? null;
  const v1 = m.volumeUsd.h1 ?? null;
  return {
    name: m.name,
    tvlUsd: m.reserveUsd,
    volume24hUsd: v24,
    volume6hUsd: v6,
    volume1hUsd: v1,
    priceChangePct: m.priceChangePct,
    txCount24h: m.txCount24h,
    createdAt: m.createdAt,
    /** Pool-level fee APR from CoinGecko 24h volume × on-chain fee rate / TVL. */
    feeAprPct: v24 !== null && m.reserveUsd ? poolFeeAprPct(v24, feeRate, m.reserveUsd) : null,
    /** h6 volume run-rate vs 24h: < 1 means trading slowed down in the last 6 hours. */
    volumeTrend6hVs24h: v24 && v6 !== null ? (v6 * 4) / v24 : null,
    feeDropAlert: v24 && v6 !== null ? (v6 * 4) / v24 < ALERT_DEFAULTS.feeDropRatio : false,
  };
}

export async function loadPoolOverview(deps: Deps, address: string): Promise<PoolOverview> {
  const context = await loadPoolContext(deps, address);
  const [sa, sb, orca] = await Promise.all([
    loadTokenSafety(deps, context.tokenA.mint, context.mints[context.tokenA.mint], context.tokenA.symbol),
    loadTokenSafety(deps, context.tokenB.mint, context.mints[context.tokenB.mint], context.tokenB.symbol),
    deps.cache.memo(`orca:${address}`, TTL.pool, () => fetchOrcaPoolStats(address, { enabled: deps.env.orcaApiEnabled, fetch: deps.fetch, now: deps.now })),
  ]);
  const m = context.market.ok ? context.market.data : null;
  const guard = poolGuard({
    ownedByWhirlpoolProgram: true, // loadWhirlpool throws otherwise
    tvlUsd: m?.reserveUsd ?? null,
    volume24hUsd: m?.volumeUsd.h24 ?? null,
    poolCreatedAt: m?.createdAt,
    tokens: [sa.safety, sb.safety],
    minTvlUsd: deps.env.minTvlUsd,
    minVolume24hUsd: deps.env.minVolume24hUsd,
    now: deps.now(),
  });
  const sources = [...context.sources, ...sa.sources, ...sb.sources];
  if (orca) sources.push(orca.source);
  return {
    context,
    guard,
    marketSummary: m ? marketSummary(m, context.whirlpool.feeRate) : null,
    crossCheck: orca?.data ?? null,
    sources,
  };
}

/**
 * Stale-price guard: on-chain price (authority) vs CoinGecko's price of token A in token B.
 * A gap above `maxGapPct` means one of them is stale or the pool is being moved; the UI warns.
 */
export function priceCheck(ctx: PoolContext, maxGapPct = 2) {
  if (!ctx.market.ok) return null;
  const m = ctx.market.data;
  const q = m.basePriceInQuote;
  let cg: number | null = null;
  if (q && q > 0) {
    if (m.baseMint === ctx.tokenA.mint && m.quoteMint === ctx.tokenB.mint) cg = q;
    else if (m.baseMint === ctx.tokenB.mint && m.quoteMint === ctx.tokenA.mint) cg = 1 / q;
  }
  if (cg === null || !(ctx.price > 0)) return null;
  const gapPct = (cg / ctx.price - 1) * 100;
  return {
    onchain: ctx.price,
    coingecko: cg,
    gapPct,
    stale: Math.abs(gapPct) > maxGapPct,
    text: Math.abs(gapPct) > maxGapPct ? `CoinGecko's price differs from the on-chain price by ${gapPct.toFixed(1)} %; market numbers may be stale.` : null,
  };
}

export function serialisePool(ctx: PoolContext) {
  const w = ctx.whirlpool;
  return {
    address: ctx.address,
    programId: WHIRLPOOL_PROGRAM_ID,
    tokenA: ctx.tokenA,
    tokenB: ctx.tokenB,
    price: ctx.price,
    priceLabel: `${ctx.tokenB.symbol} per ${ctx.tokenA.symbol}`,
    feeRate: w.feeRate,
    feeRatePct: w.feeRate * 100,
    tickSpacing: w.tickSpacing,
    tickCurrentIndex: w.tickCurrentIndex,
    sqrtPrice: w.sqrtPrice.toString(),
    liquidityActive: w.liquidity.toString(),
    rewardMints: w.rewardMints,
  };
}
