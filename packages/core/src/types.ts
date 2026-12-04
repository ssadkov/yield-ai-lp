/** Where a number came from. Every API response and every estimate carries a list of these. */
export type SourceKind = "coingecko" | "onchain" | "orca-api" | "estimate" | "fixture" | "config";

export interface Source {
  kind: SourceKind;
  /** Short human label, e.g. "CoinGecko onchain pool data". */
  label: string;
  /** Endpoint path or account address (never contains a key). */
  ref?: string;
  /** ISO time the underlying data was fetched / observed. */
  asOf?: string;
  /** True when the data came from fixtures/ rather than a live call. */
  fixture?: boolean;
}

/** One OHLCV candle; timestamps in unix seconds, ascending order after normalisation. */
export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  /** Volume in USD. */
  v: number;
}

export type Timeframe = "minute" | "hour" | "day";

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  minute: 60,
  hour: 3600,
  day: 86400,
};

export interface Assumption {
  text: string;
}

/** Result of a math function: the numbers plus the assumptions and method behind them. */
export interface WithAssumptions {
  method: string;
  assumptions: string[];
}

export interface TokenRef {
  mint: string;
  symbol: string;
  decimals: number;
}
