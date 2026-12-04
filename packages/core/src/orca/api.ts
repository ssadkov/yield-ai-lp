import type { Source } from "../types.js";

export const ORCA_API_BASE = "https://api.orca.so/v2/solana";

export interface OrcaPoolStats {
  address: string;
  feeRate: number;
  tickSpacing: number;
  tvlUsd: number | null;
  price: number | null;
  stats: Record<"24h" | "7d" | "30d", { volume: number | null; fees: number | null; yieldOverTvl: number | null } | undefined>;
  /** yieldOverTvl over 24h annualised, in % — a cross-check only. */
  apr24hPct: number | null;
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
}

export function parseOrcaPool(json: unknown): OrcaPoolStats {
  const d = (json as { data?: Record<string, unknown> })?.data;
  if (!d || typeof d.address !== "string") throw new Error("bad Orca pool response");
  const stats = (d.stats ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const s = (k: "24h" | "7d" | "30d") =>
    stats[k] ? { volume: num(stats[k]!.volume), fees: num(stats[k]!.fees), yieldOverTvl: num(stats[k]!.yieldOverTvl) } : undefined;
  const y24 = s("24h")?.yieldOverTvl ?? null;
  return {
    address: d.address,
    feeRate: (num(d.feeRate) ?? 0) / 1_000_000,
    tickSpacing: num(d.tickSpacing) ?? 0,
    tvlUsd: num(d.tvlUsdc),
    price: num(d.price),
    stats: { "24h": s("24h"), "7d": s("7d"), "30d": s("30d") },
    apr24hPct: y24 === null ? null : y24 * 365 * 100,
  };
}

/** Optional cross-check. Returns null when disabled or on any failure — never required. */
export async function fetchOrcaPoolStats(
  address: string,
  opts: { enabled: boolean; fetch?: typeof fetch; timeoutMs?: number; now?: () => Date }
): Promise<{ data: OrcaPoolStats; source: Source } | null> {
  if (!opts.enabled) return null;
  const f = opts.fetch ?? fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 8000);
  try {
    const res = await f(`${ORCA_API_BASE}/pools/${encodeURIComponent(address)}?stats=24h,7d,30d`, {
      headers: { Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return {
      data: parseOrcaPool(await res.json()),
      source: { kind: "orca-api", label: "Orca API pool stats (cross-check)", ref: `orca:/pools/${address}`, asOf: (opts.now?.() ?? new Date()).toISOString() },
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
