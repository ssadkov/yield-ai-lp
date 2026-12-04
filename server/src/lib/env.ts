import { coinGeckoConfigFromEnv, isSolanaAddress, type CoinGeckoConfig } from "@yield-ai-lp/core";

export interface ServerEnv {
  coingecko: CoinGeckoConfig;
  rpcUrl: string;
  orcaApiEnabled: boolean;
  cronSecret: string | null;
  /** Yield AI fee share of collected trading fees, in bps (SPEC §8). Never hard-coded. */
  feeBps: number;
  /** null → no fee instructions at all. */
  feeRecipient: string | null;
  ai: { provider: "near" | "openai_compatible"; baseUrl: string | null; apiKey: string | null; model: string | null };
  upstash: { url: string; token: string } | null;
  minTvlUsd?: number;
  minVolume24hUsd?: number;
}

function int(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return v !== undefined && v.trim() !== "" && Number.isFinite(n) ? Math.floor(n) : fallback;
}

export function readEnv(env: Record<string, string | undefined> = process.env): ServerEnv {
  const feeBpsRaw = int(env.FEE_BPS, 0);
  const feeBps = Math.max(0, Math.min(10_000, feeBpsRaw));
  const rec = env.FEE_RECIPIENT?.trim();
  const upUrl = env.UPSTASH_REDIS_REST_URL?.trim();
  const upTok = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return {
    coingecko: coinGeckoConfigFromEnv(env),
    rpcUrl: env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com",
    orcaApiEnabled: (env.ORCA_API_ENABLED ?? "true").trim().toLowerCase() !== "false",
    cronSecret: env.CRON_SECRET?.trim() || null,
    feeBps,
    feeRecipient: rec && isSolanaAddress(rec) ? rec : null,
    ai: {
      provider: env.AI_PROVIDER === "openai_compatible" ? "openai_compatible" : "near",
      baseUrl: env.AI_BASE_URL?.trim() || null,
      apiKey: env.AI_API_KEY?.trim() || null,
      model: env.AI_MODEL?.trim() || null,
    },
    upstash: upUrl && upTok ? { url: upUrl, token: upTok } : null,
    minTvlUsd: env.POOL_MIN_TVL_USD ? int(env.POOL_MIN_TVL_USD, 50_000) : undefined,
    minVolume24hUsd: env.POOL_MIN_VOLUME_24H_USD ? int(env.POOL_MIN_VOLUME_24H_USD, 10_000) : undefined,
  };
}

/** True when the Yield AI fee is active (SPEC §8): FEE_BPS > 0 and a valid FEE_RECIPIENT. */
export function feeActive(env: ServerEnv): boolean {
  return env.feeBps > 0 && env.feeRecipient !== null;
}
