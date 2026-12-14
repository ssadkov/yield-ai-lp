import { FEATURED_POOLS } from '@core/config'
import type { FeaturedResponse, FinderResponse } from './types'

export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const gold = FEATURED_POOLS.find((p) => p.kind === 'Gold xStock')!

// The APK and the featured feed can be deployed independently. Never substitute a symbol lookalike.
export async function currentSelection(
  feed: FeaturedResponse,
  lookup: () => Promise<FinderResponse>,
): Promise<FeaturedResponse> {
  const byId = new Map(feed.pools.map((p) => [p.address, p]))
  let extra: FinderResponse | undefined
  if (!byId.has(gold.address)) {
    try {
      extra = await lookup()
      const row = extra.pools.find((p) => p.address === gold.address)
      if (row) byId.set(row.address, { ...row, ...gold })
    } catch {
      /* Keep available pools and show the retry affordance. */
    }
  }
  return {
    ...feed,
    sources: [...feed.sources, ...(extra?.sources ?? [])],
    pools: FEATURED_POOLS.flatMap((f) => {
      const row = byId.get(f.address)
      return row ? [{ ...row, ...f }] : []
    }),
  }
}

// Daily realized volatility, computed from hourly closes by the volatility endpoint.
// Describes price risk only, never overrides the pool guard.
export function priceRisk(sigma?: number | null) {
  if (sigma == null || !Number.isFinite(sigma) || sigma < 0) return null
  return sigma < 0.01 ? 'Lower' : sigma < 0.03 ? 'Medium' : 'High'
}

export function feeText(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '—'
  if (value > 0 && value < 0.01) return '<$0.01'
  return '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function feeRate(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '—'
  if (value > 0 && value < 0.1) return '<0.1%'
  return value.toFixed(1) + '%'
}

export function parseBudget(input: string) {
  const clean = input.trim().replace(',', '.')
  return /^\d+(?:\.\d*)?$/.test(clean) ? Number(clean) : NaN
}
