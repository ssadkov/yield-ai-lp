/** Single place for the default pool, pool-guard minimums and the peg map (SPEC §4.3, §4.1 #6). */

export const DEFAULT_POOL = {
  address: "HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM",
  label: "cbBTC/USDC",
  note: "Default and demo pool (fee 0.04 %, tick spacing 4). Any Orca Whirlpool is supported.",
} as const;

/**
 * Pools shown on the home screen before a wallet connects (chosen 2026-12-11 with the owner: BTC,
 * SOL, a yield-bearing stablecoin and a tokenized stock; each one of the largest Orca pools of its
 * kind on CoinGecko that day). The order here is the order on screen.
 */
export const FEATURED_POOLS = [
  { address: "HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM", kind: "Bitcoin", blurb: "Earn fees from BTC trading." },
  { address: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE", kind: "Solana", blurb: "The busiest SOL pool on Orca." },
  {
    address: "6fteKNvMdv7tYmBoJHhj1jx6rHcEwC6RdSEmVpyS613J",
    kind: "Stablecoins",
    blurb: "Two dollar tokens; syrupUSDC also earns Maple's own yield, not counted here.",
  },
  { address: "6R4r93V5fcMzc13CL2enEepDSYcr4Qx3ptZBDwudTXCo", kind: "Tokenized stock", blurb: "NVIDIA stock token (xStocks) against USDC." },
] as const;

export const POOL_GUARD_DEFAULTS = {
  minTvlUsd: 50_000,
  minVolume24hUsd: 10_000,
} as const;

export const ALERT_DEFAULTS = {
  nearEdgeThreshold: 0.25,
  pegDeviationPct: 0.5,
  /** Realised σ of the last hours ≥ this multiple of the planning σ → volatility spike. */
  volSpikeRatio: 2,
  /** CoinGecko h6 volume run-rate below this share of h24 → fee APR drop. */
  feeDropRatio: 0.5,
  cooldownMinutes: 60,
} as const;

export type PegTarget =
  | { kind: "usd"; value: 1 }
  | { kind: "coin"; coingeckoId: string; note?: string }
  /** Liquid staking token: worth `of` × an exchange rate that grows; no peg alert until the rate is read on-chain. */
  | { kind: "lst"; of: string };

export interface PegEntry {
  mint: string;
  symbol: string;
  /** CoinGecko coin id of this token (for simple/price). */
  coingeckoId: string;
  target: PegTarget;
}

/**
 * Mint → CoinGecko coin id (each verified with CoinGecko onchain token info, 2026-12-05) and peg target. Extend here; nothing else in the code knows about
 * specific tokens. LSTs (value = SOL × exchange rate) are listed without a peg target until the
 * rate is read on-chain.
 */
export const PEG_MAP: PegEntry[] = [
  { mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", symbol: "cbBTC", coingeckoId: "coinbase-wrapped-btc", target: { kind: "coin", coingeckoId: "bitcoin" } },
  { mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", symbol: "WBTC", coingeckoId: "wrapped-btc-wormhole", target: { kind: "coin", coingeckoId: "bitcoin" } },
  { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", coingeckoId: "usd-coin", target: { kind: "usd", value: 1 } },
  { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", symbol: "USDT", coingeckoId: "tether", target: { kind: "usd", value: 1 } },
  { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", symbol: "PYUSD", coingeckoId: "paypal-usd", target: { kind: "usd", value: 1 } },
  { mint: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", symbol: "USDS", coingeckoId: "usds", target: { kind: "usd", value: 1 } },
  { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", symbol: "mSOL", coingeckoId: "msol", target: { kind: "lst", of: "solana" } },
  { mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", symbol: "JitoSOL", coingeckoId: "jito-staked-sol", target: { kind: "lst", of: "solana" } },
  { mint: "So11111111111111111111111111111111111111112", symbol: "SOL", coingeckoId: "solana", target: { kind: "coin", coingeckoId: "solana", note: "wrapped SOL = SOL" } },
];

export function pegEntry(mint: string): PegEntry | undefined {
  return PEG_MAP.find((p) => p.mint === mint);
}

/** Tokens whose USD value is (meant to be) ~$1 — used for wording only, never for maths. */
export function isUsdStable(mint: string): boolean {
  return pegEntry(mint)?.target.kind === "usd";
}
