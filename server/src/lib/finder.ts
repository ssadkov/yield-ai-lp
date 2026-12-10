import {
  DEFAULT_POOL,
  decodeWhirlpool,
  isSolanaAddress,
  poolFeeAprPct,
  poolGuard,
  WHIRLPOOL_PROGRAM_ID,
  type CgResult,
  type PoolMarket,
  type Source,
} from "@yield-ai-lp/core";
import type { Deps } from "./deps";
import { TTL } from "./cache";
import { HttpError } from "./http";

export type FinderSort = "volume" | "tvl" | "feeApr";

export interface FinderRow {
  address: string;
  name: string;
  baseMint: string;
  quoteMint: string;
  baseSymbol?: string;
  quoteSymbol?: string;
  baseImageUrl?: string | null;
  quoteImageUrl?: string | null;
  basePriceUsd: number | null;
  quotePriceUsd: number | null;
  tvlUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  feeRatePct: number | null;
  tickSpacing: number | null;
  feeAprPct: number | null;
  isDefault: boolean;
  guard: { verdict: "ok" | "warn" | "blocked"; reasons: string[] };
}

function isOrca(p: PoolMarket) {
  return (p.dexId ?? "").toLowerCase().startsWith("orca");
}

/** Light pool guard for lists: on-chain program owner + fee rate (one batched RPC call), CoinGecko TVL/volume/age. */
export async function enrichRows(deps: Deps, pools: PoolMarket[]): Promise<{ rows: FinderRow[]; source: Source }> {
  const orca = pools.filter(isOrca).filter((p) => isSolanaAddress(p.address));
  let accounts: Array<{ owner: string; data: Uint8Array } | null> = [];
  try {
    accounts = orca.length ? await deps.reader.getAccounts(orca.map((p) => p.address)) : [];
  } catch {
    throw new HttpError(502, "Solana RPC unavailable");
  }
  const rows = orca.map((p, i) => {
    const acc = accounts[i];
    const isWp = !!acc && acc.owner === WHIRLPOOL_PROGRAM_ID;
    let feeRate: number | null = null;
    let tickSpacing: number | null = null;
    if (isWp) {
      try {
        const w = decodeWhirlpool(acc!.data, p.address);
        feeRate = w.feeRate;
        tickSpacing = w.tickSpacing;
      } catch {
        /* undecodable → treated as not a whirlpool below */
      }
    }
    const g = poolGuard({
      ownedByWhirlpoolProgram: isWp && feeRate !== null,
      tvlUsd: p.reserveUsd,
      volume24hUsd: p.volumeUsd.h24 ?? null,
      poolCreatedAt: p.createdAt,
      tokens: [],
      minTvlUsd: deps.env.minTvlUsd,
      minVolume24hUsd: deps.env.minVolume24hUsd,
      now: deps.now(),
    });
    const v24 = p.volumeUsd.h24 ?? null;
    return {
      address: p.address,
      name: p.name,
      baseMint: p.baseMint,
      quoteMint: p.quoteMint,
      baseSymbol: p.baseSymbol,
      quoteSymbol: p.quoteSymbol,
      baseImageUrl: p.baseImageUrl ?? null,
      quoteImageUrl: p.quoteImageUrl ?? null,
      basePriceUsd: p.basePriceUsd,
      quotePriceUsd: p.quotePriceUsd,
      tvlUsd: p.reserveUsd,
      volume24hUsd: v24,
      priceChange24hPct: p.priceChangePct.h24 ?? null,
      feeRatePct: feeRate === null ? null : feeRate * 100,
      tickSpacing,
      feeAprPct: feeRate !== null && v24 !== null && p.reserveUsd ? poolFeeAprPct(v24, feeRate, p.reserveUsd) : null,
      isDefault: p.address === DEFAULT_POOL.address,
      guard: { verdict: g.verdict, reasons: g.checks.filter((c) => c.level !== "pass").map((c) => c.text) },
    } satisfies FinderRow;
  });
  return {
    rows,
    source: { kind: "onchain", label: "Whirlpool accounts (program owner, fee rate)", asOf: deps.now().toISOString() },
  };
}

export function sortRows(rows: FinderRow[], sort: FinderSort): FinderRow[] {
  const key = (r: FinderRow) => (sort === "tvl" ? r.tvlUsd : sort === "feeApr" ? r.feeAprPct : r.volume24hUsd) ?? -1;
  return [...rows].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return key(b) - key(a);
  });
}

function cached(deps: Deps, key: string, fn: () => Promise<CgResult<PoolMarket[]>>) {
  return deps.cache.memo(key, TTL.lists, fn, (r) => r.ok);
}

/**
 * Pool finder. token = mint → CoinGecko token pools; token = text → CoinGecko pool search;
 * no token → Orca pools on Solana (megafilter with TVL/volume minimums on the Analyst plan).
 */
export async function findPools(deps: Deps, token: string | null): Promise<{ result: CgResult<PoolMarket[]>; mode: string }> {
  const t = token?.trim() ?? "";
  if (t && isSolanaAddress(t)) return { result: await cached(deps, `cg:tp:${t}`, () => deps.cg.tokenPools(t)), mode: "token-pools" };
  if (t) {
    if (t.length > 64) throw new HttpError(400, "token query too long");
    return { result: await cached(deps, `cg:search:${t.toLowerCase()}`, () => deps.cg.searchPools(t)), mode: "search" };
  }
  if (deps.cg.hasAnalyst) {
    const mf = await cached(deps, "cg:megafilter", () =>
      deps.cg.megafilterOrca({ minReserveUsd: deps.env.minTvlUsd ?? 50_000, minVolume24hUsd: deps.env.minVolume24hUsd ?? 10_000 })
    );
    if (mf.ok) return { result: mf, mode: "megafilter" };
  }
  return { result: await cached(deps, "cg:dex:orca", () => deps.cg.dexPools("orca")), mode: "orca-top" };
}
