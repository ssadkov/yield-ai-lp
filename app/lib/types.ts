/** Shapes of the server's JSON responses (server/src/app/api/v1). Only fields the app uses. */
import type { Source } from '@core/types'

export type { Source }

export interface Attribution {
  text: string
  url: string
}

export interface Meta {
  sources: Source[]
  asOf: string
  attribution?: Attribution
}

export interface GuardCheck {
  id: string
  level: 'pass' | 'warn' | 'block' | 'unknown'
  text: string
  source: string
}

export interface TokenSafety {
  mint: string
  symbol: string
  verdict: 'ok' | 'warn' | 'blocked'
  checks: GuardCheck[]
}

export interface PoolGuard {
  verdict: 'ok' | 'warn' | 'blocked'
  checks: GuardCheck[]
  tokens: TokenSafety[]
}

export interface PoolToken {
  mint: string
  symbol: string
  decimals: number
  programId: string
  priceUsd: number | null
}

export interface PoolInfo {
  address: string
  tokenA: PoolToken
  tokenB: PoolToken
  price: number
  priceLabel: string
  feeRatePct: number
  tickSpacing: number
  tickCurrentIndex: number
  liquidityActive: string
}

export interface PoolMarket {
  name: string
  tvlUsd: number | null
  volume24hUsd: number | null
  volume6hUsd: number | null
  priceChangePct: Record<string, number>
  feeAprPct: number | null
  volumeTrend6hVs24h: number | null
  createdAt: string | null
}

export interface PoolOverview extends Meta {
  pool: PoolInfo
  market: PoolMarket | null
  marketError: { reason: string; message: string } | null
  guard: PoolGuard
  crossCheck: { label: string; apr24hPct: number | null } | null
  priceCheck?: { onchain: number; coingecko: number; gapPct: number; stale: boolean; text: string | null } | null
}

export interface FinderRow {
  address: string
  name: string
  baseSymbol?: string
  quoteSymbol?: string
  baseMint?: string
  quoteMint?: string
  baseImageUrl?: string | null
  quoteImageUrl?: string | null
  basePriceUsd?: number | null
  quotePriceUsd?: number | null
  tvlUsd: number | null
  volume24hUsd: number | null
  priceChange24hPct: number | null
  feeRatePct: number | null
  feeAprPct: number | null
  isDefault: boolean
  guard: { verdict: 'ok' | 'warn' | 'blocked'; reasons: string[] }
}

export interface FeaturedRow extends FinderRow {
  kind: string
  blurb: string
}

export interface FeaturedResponse extends Meta {
  pools: FeaturedRow[]
  note?: string
}

export interface FinderResponse extends Meta {
  mode?: string
  pools: FinderRow[]
  note?: string
}

export interface Candle {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
}

export interface Scenario {
  label: string
  price: number
  changePct: number
  positionUsd: number
  holdUsd: number
  vsHoldUsd: number
  vsHoldPct: number
  composition: string
}

export interface BacktestStrategy {
  inRangeShare: number
  estFeesUsd: number
  rebalances: number
  endValueUsd: number
}

export interface Plan {
  pool: PoolInfo
  guard: PoolGuard
  input: {
    mode: 'width' | 'targetDays'
    targetDays?: number
    widthPct?: number
    slippageBps: number
    windowDays: number
  }
  volatility: { sigmaDaily: number; sigmaAnnual: number; candlesUsed: number; method: string }
  range: {
    tickLower: number
    tickUpper: number
    lowerPrice: number
    upperPrice: number
    lowerPct: number
    upperPct: number
    widthPct: number
  }
  deposit: {
    amountA: number
    amountB: number
    amountARaw: string
    amountBRaw: string
    maxARaw: string
    maxBRaw: string
    valueUsd: number
  }
  expectedDaysInRange: { days: number; method: string }
  fees: {
    feesPerDayUsd: number
    feeAprPct: number
    poolFees24hUsd: number
    share: number
    method: string
    assumptions: string[]
  }
  backtest: null | {
    hours: number
    from: string | null
    to: string | null
    static: BacktestStrategy
    recentre: BacktestStrategy
    holdEndValueUsd: number
    method: string
    assumptions: string[]
  }
  scenarios: { scenarios: Scenario[]; method: string; assumptions: string[] }
  risk: string[]
}

export interface PlanResponse extends Meta {
  plan: Plan
}

export interface PositionView {
  positionMint: string
  pool: string
  label: string
  tokenA: {
    mint: string
    symbol: string
    decimals: number
    priceUsd: number | null
    amount: number
    valueUsd: number | null
  }
  tokenB: {
    mint: string
    symbol: string
    decimals: number
    priceUsd: number | null
    amount: number
    valueUsd: number | null
  }
  tickLower: number
  tickUpper: number
  price: number
  lowerPrice: number
  upperPrice: number
  status: 'in-range' | 'below-range' | 'above-range'
  edge: { d: number; nearEdge: boolean; nearestEdge: 'lower' | 'upper'; toLowerPct: number; toUpperPct: number }
  fees: { feeOwedARaw: string; feeOwedBRaw: string; feeA: number; feeB: number; valueUsd: number | null; live: boolean }
  valueUsd: number | null
  riskLine: string
}

export interface PositionsResponse extends Meta {
  owner: string
  positions: PositionView[]
  totalUsd: number
}

export interface FeeSummary {
  active: boolean
  bps: number
  pct: number
  recipient: string | null
  transfers: Array<{
    mint: string
    symbol: string
    amountRaw: string
    amount: number
    usd: number | null
    destination: string
  }>
  skipped: Array<{ mint: string; symbol: string; reason: string }>
  text: string
}

export interface TxResponse {
  transactions: string[]
  summary: Record<string, unknown> & {
    action: 'open' | 'claim' | 'close' | 'rebalance'
    text: string
    pool: string
    yieldAiFee?: FeeSummary
  }
  expiresAt: string
  signers: { feePayer: string; extra: string[] }
  details: Array<{ label: string; bytes: number; programs: string[] }>
}

export interface ApiError {
  error: string
  issues?: Array<{ path: string; message: string }>
  guard?: PoolGuard
  coingecko?: { reason: string; requiredPlan?: string }
}
