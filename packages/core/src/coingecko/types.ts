import type { Candle, Source } from "../types";

export type CoinGeckoPlan = "pro" | "demo" | "none";

export interface CoinGeckoConfig {
  plan: CoinGeckoPlan;
  /** Read from env by the caller. Never logged, never included in errors or sources. */
  apiKey?: string;
  /** Override of the base URL (e.g. a mock server in tests). */
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Retries on 429 / 5xx. */
  retries?: number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export type CgFailureReason = "needs-plan" | "not-found" | "rate-limited" | "bad-request" | "error";

export type CgResult<T> =
  | { ok: true; data: T; source: Source }
  | { ok: false; reason: CgFailureReason; message: string; requiredPlan?: string; status?: number; source: Source };

export interface PoolMarket {
  address: string;
  name: string;
  dexId: string | null;
  baseMint: string;
  quoteMint: string;
  baseSymbol?: string;
  quoteSymbol?: string;
  baseCoinGeckoId?: string | null;
  quoteCoinGeckoId?: string | null;
  /** Token logos from CoinGecko (only when the response included the tokens). */
  baseImageUrl?: string | null;
  quoteImageUrl?: string | null;
  basePriceUsd: number | null;
  quotePriceUsd: number | null;
  /** Price of the base token in quote tokens. */
  basePriceInQuote: number | null;
  reserveUsd: number | null;
  volumeUsd: { m5?: number; m15?: number; m30?: number; h1?: number; h6?: number; h24?: number };
  priceChangePct: { m5?: number; m15?: number; m30?: number; h1?: number; h6?: number; h24?: number };
  txCount24h: number | null;
  createdAt: string | null;
  poolFeePct: number | null;
}

export interface OhlcvSeries {
  candles: Candle[];
  baseMint?: string;
  quoteMint?: string;
  baseSymbol?: string;
  quoteSymbol?: string;
}

export interface Trade {
  txHash: string;
  time: string;
  kind: "buy" | "sell" | string;
  volumeUsd: number;
  fromMint: string;
  toMint: string;
  fromAmount: number;
  toAmount: number;
  priceFromUsd: number;
}

export interface TokenInfo {
  mint: string;
  name: string;
  symbol: string;
  decimals: number | null;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  gtScore: number | null;
  gtVerified: boolean | null;
  holdersCount: number | null;
  top10HoldersPct: number | null;
  /** CoinGecko reports "no"/null when renounced; any other value = authority present. */
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isHoneypot: string | null;
}

export interface TopHolder {
  address: string;
  amount: number;
  percentage: number;
  label?: string | null;
}

export interface SimplePrice {
  usd: number;
  usd24hChange: number | null;
}

export interface CoinByContract {
  id: string;
  symbol: string;
  name: string;
}
