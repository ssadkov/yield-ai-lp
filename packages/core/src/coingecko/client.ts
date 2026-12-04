import type { Source, Timeframe } from "../types.js";
import type {
  CgFailureReason,
  CgResult,
  CoinByContract,
  CoinGeckoConfig,
  CoinGeckoPlan,
  OhlcvSeries,
  PoolMarket,
  SimplePrice,
  TokenInfo,
  TopHolder,
  Trade,
} from "./types.js";
import {
  parseCoinByContract,
  parseOhlcv,
  parsePoolList,
  parsePoolResponse,
  parseSimplePrice,
  parseTokenInfo,
  parseTokenPrices,
  parseTopHolders,
  parseTrades,
} from "./parse.js";

export const COINGECKO_PRO_BASE = "https://pro-api.coingecko.com/api/v3";
export const COINGECKO_DEMO_BASE = "https://api.coingecko.com/api/v3";
export const GECKOTERMINAL_BASE = "https://api.geckoterminal.com/api/v2";
export const COINGECKO_ATTRIBUTION = {
  text: "Data by CoinGecko",
  url: "https://www.coingecko.com/en/api",
} as const;

const NETWORK = "solana";

/** Which plan an endpoint needs (verified against docs.coingecko.com 2026-12-05). */
export const PLAN_GATED = {
  megafilter: "Analyst",
  topHolders: "Analyst",
} as const;

type Surface = "onchain" | "core";

export class CoinGeckoClient {
  readonly plan: CoinGeckoPlan;
  private readonly apiKey?: string;
  private readonly baseOverride?: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => Date;

  constructor(config: CoinGeckoConfig) {
    this.plan = config.plan;
    this.apiKey = config.apiKey?.trim() || undefined;
    this.baseOverride = config.baseUrl?.trim() || undefined;
    this.fetchFn = config.fetch ?? ((...args) => fetch(...args));
    this.timeoutMs = config.timeoutMs ?? 10_000;
    this.retries = config.retries ?? 2;
    this.sleep = config.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = config.now ?? (() => new Date());
    if ((this.plan === "pro" || this.plan === "demo") && !this.apiKey) {
      throw new Error(`COINGECKO_PLAN=${this.plan} needs COINGECKO_API_KEY`);
    }
  }

  get hasAnalyst(): boolean {
    return this.plan === "pro";
  }

  /** Base URL and path prefix for a surface; never includes the key. */
  private base(surface: Surface): { base: string; prefix: string } {
    if (this.baseOverride) return { base: this.baseOverride, prefix: surface === "onchain" && this.plan !== "none" ? "/onchain" : "" };
    if (this.plan === "pro") return { base: COINGECKO_PRO_BASE, prefix: surface === "onchain" ? "/onchain" : "" };
    if (this.plan === "demo") return { base: COINGECKO_DEMO_BASE, prefix: surface === "onchain" ? "/onchain" : "" };
    return surface === "onchain" ? { base: GECKOTERMINAL_BASE, prefix: "" } : { base: COINGECKO_DEMO_BASE, prefix: "" };
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { Accept: "application/json" };
    if (this.apiKey && this.plan === "pro") h["x-cg-pro-api-key"] = this.apiKey;
    if (this.apiKey && this.plan === "demo") h["x-cg-demo-api-key"] = this.apiKey;
    return h;
  }

  private source(path: string, label: string): Source {
    return { kind: "coingecko", label, ref: path, asOf: this.now().toISOString() };
  }

  private fail<T>(reason: CgFailureReason, message: string, src: Source, extra: Partial<{ requiredPlan: string; status: number }> = {}): CgResult<T> {
    return { ok: false, reason, message, source: src, ...extra };
  }

  /** GET a path (relative to the surface), parse with `parse`. Retries on 429/5xx with backoff. */
  async get<T>(surface: Surface, path: string, query: Record<string, string | number | undefined>, label: string, parse: (json: unknown) => T): Promise<CgResult<T>> {
    const { base, prefix } = this.base(surface);
    const qs = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join("&");
    const relPath = `${prefix}${path}${qs ? `?${qs}` : ""}`;
    const src = this.source(`${surface === "onchain" ? "onchain" : "coingecko"}:${path}`, label);
    const url = `${base}${relPath}`;
    let attempt = 0;
    for (;;) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      let res: Response;
      try {
        res = await this.fetchFn(url, { headers: this.headers(), signal: ctrl.signal });
      } catch (err) {
        clearTimeout(timer);
        if (attempt < this.retries) {
          attempt += 1;
          await this.sleep(500 * 2 ** attempt);
          continue;
        }
        const msg = err instanceof Error && err.name === "AbortError" ? "timeout" : "network error";
        return this.fail("error", `CoinGecko ${label}: ${msg}`, src);
      }
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        if (attempt < this.retries) {
          attempt += 1;
          const ra = Number(res.headers.get("retry-after"));
          await this.sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 30) * 1000 : 1000 * 2 ** attempt);
          continue;
        }
        return this.fail(res.status === 429 ? "rate-limited" : "error", `CoinGecko ${label}: HTTP ${res.status}`, src, { status: res.status });
      }
      if (res.status === 401 || res.status === 403) {
        return this.fail("needs-plan", `CoinGecko ${label}: not available on the current plan`, src, { status: res.status, requiredPlan: "Analyst" });
      }
      if (res.status === 404) return this.fail("not-found", `CoinGecko ${label}: not found`, src, { status: 404 });
      if (!res.ok) return this.fail("bad-request", `CoinGecko ${label}: HTTP ${res.status}`, src, { status: res.status });
      try {
        const json = await res.json();
        return { ok: true, data: parse(json), source: src };
      } catch (err) {
        return this.fail("error", `CoinGecko ${label}: unexpected response (${err instanceof Error ? err.message : "parse"})`, src);
      }
    }
  }

  private gated<T>(feature: keyof typeof PLAN_GATED, path: string, label: string): CgResult<T> | null {
    if (this.hasAnalyst) return null;
    return this.fail("needs-plan", `${label} is available with the CoinGecko ${PLAN_GATED[feature]} plan`, this.source(`onchain:${path}`, label), {
      requiredPlan: PLAN_GATED[feature],
    });
  }

  // ---- onchain (GeckoTerminal) ----

  pool(address: string): Promise<CgResult<PoolMarket>> {
    return this.get("onchain", `/networks/${NETWORK}/pools/${address}`, { include: "base_token,quote_token,dex" }, "pool", parsePoolResponse);
  }

  poolsMulti(addresses: string[]): Promise<CgResult<PoolMarket[]>> {
    const max = this.hasAnalyst ? 50 : 30;
    return this.get("onchain", `/networks/${NETWORK}/pools/multi/${addresses.slice(0, max).join(",")}`, { include: "base_token,quote_token,dex" }, "pools", parsePoolList);
  }

  searchPools(query: string, page = 1): Promise<CgResult<PoolMarket[]>> {
    return this.get("onchain", `/search/pools`, { query, network: NETWORK, include: "base_token,quote_token,dex", page }, "pool search", parsePoolList);
  }

  tokenPools(mint: string, page = 1, sort = "h24_volume_usd_liquidity_desc"): Promise<CgResult<PoolMarket[]>> {
    return this.get("onchain", `/networks/${NETWORK}/tokens/${mint}/pools`, { include: "base_token,quote_token,dex", page, sort }, "token pools", parsePoolList);
  }

  trendingPools(duration: "5m" | "1h" | "6h" | "24h" = "24h"): Promise<CgResult<PoolMarket[]>> {
    return this.get("onchain", `/networks/${NETWORK}/trending_pools`, { include: "base_token,quote_token,dex", duration }, "trending pools", parsePoolList);
  }

  dexPools(dex = "orca", page = 1, sort = "h24_volume_usd_desc"): Promise<CgResult<PoolMarket[]>> {
    return this.get("onchain", `/networks/${NETWORK}/dexes/${dex}/pools`, { include: "base_token,quote_token,dex", page, sort }, "DEX pools", parsePoolList);
  }

  /** Analyst plan: megafilter for Orca pools on Solana with minimum TVL / volume. */
  async megafilterOrca(params: { minReserveUsd?: number; minVolume24hUsd?: number; sort?: string; page?: number } = {}): Promise<CgResult<PoolMarket[]>> {
    const path = "/pools/megafilter";
    const g = this.gated<PoolMarket[]>("megafilter", path, "Pool megafilter");
    if (g) return g;
    return this.get(
      "onchain",
      path,
      {
        networks: NETWORK,
        dexes: "orca",
        include: "base_token,quote_token,dex",
        reserve_in_usd_min: params.minReserveUsd,
        h24_volume_usd_min: params.minVolume24hUsd,
        sort: params.sort ?? "h24_volume_usd_desc",
        page: params.page,
      },
      "pool megafilter",
      parsePoolList
    );
  }

  tokenInfo(mint: string): Promise<CgResult<TokenInfo>> {
    return this.get("onchain", `/networks/${NETWORK}/tokens/${mint}/info`, {}, "token info", parseTokenInfo);
  }

  async topHolders(mint: string, holders = 20): Promise<CgResult<TopHolder[]>> {
    const path = `/networks/${NETWORK}/tokens/${mint}/top_holders`;
    const g = this.gated<TopHolder[]>("topHolders", path, "Top holders");
    if (g) return g;
    return this.get("onchain", path, { holders }, "top holders", parseTopHolders);
  }

  /**
   * OHLCV. `currency: "token"` returns prices in the other token of the pool; `token` chooses which
   * side the price is for (base | quote | mint).
   */
  ohlcv(
    pool: string,
    timeframe: Timeframe,
    opts: { aggregate?: number; limit?: number; beforeTimestamp?: number; currency?: "usd" | "token"; token?: string } = {}
  ): Promise<CgResult<OhlcvSeries>> {
    return this.get(
      "onchain",
      `/networks/${NETWORK}/pools/${pool}/ohlcv/${timeframe}`,
      {
        aggregate: opts.aggregate,
        limit: Math.min(opts.limit ?? 100, 1000),
        before_timestamp: opts.beforeTimestamp,
        currency: opts.currency,
        token: opts.token,
      },
      `OHLCV ${timeframe}`,
      parseOhlcv
    );
  }

  trades(pool: string, minVolumeUsd?: number): Promise<CgResult<Trade[]>> {
    return this.get(
      "onchain",
      `/networks/${NETWORK}/pools/${pool}/trades`,
      { trade_volume_in_usd_greater_than: minVolumeUsd },
      "pool trades",
      parseTrades
    );
  }

  tokenPrices(mints: string[]): Promise<CgResult<Record<string, number>>> {
    const max = this.hasAnalyst ? 100 : 30;
    const unique = Array.from(new Set(mints)).filter(Boolean).slice(0, max);
    return this.get("onchain", `/simple/networks/${NETWORK}/token_price/${unique.join(",")}`, {}, "token prices", parseTokenPrices);
  }

  // ---- core CoinGecko (non-onchain) ----

  simplePrice(ids: string[]): Promise<CgResult<Record<string, SimplePrice>>> {
    return this.get("core", "/simple/price", { ids: Array.from(new Set(ids)).join(","), vs_currencies: "usd", include_24hr_change: "true" }, "simple price", parseSimplePrice);
  }

  coinByContract(mint: string): Promise<CgResult<CoinByContract>> {
    return this.get("core", `/coins/solana/contract/${mint}`, {}, "coin by contract", parseCoinByContract);
  }
}

export function coinGeckoConfigFromEnv(env: Record<string, string | undefined>, extra: Partial<CoinGeckoConfig> = {}): CoinGeckoConfig {
  const raw = (env.COINGECKO_PLAN ?? "none").trim().toLowerCase();
  const plan: CoinGeckoPlan = raw === "pro" || raw === "demo" ? raw : "none";
  return { plan, apiKey: env.COINGECKO_API_KEY, baseUrl: env.COINGECKO_BASE_URL, ...extra };
}
