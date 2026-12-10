import { describe, expect, it } from 'vitest'
import { advise, holdingsFrom, perDay } from '../advisor'
import type { FeaturedRow, PositionView } from '../types'

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const SOL = 'So11111111111111111111111111111111111111112'
const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij'

function pool(name: string, baseMint: string, baseSymbol: string, apr: number, basePrice: number): FeaturedRow {
  return {
    address: `pool-${baseSymbol}`,
    name,
    baseMint,
    quoteMint: USDC,
    baseSymbol,
    quoteSymbol: 'USDC',
    basePriceUsd: basePrice,
    quotePriceUsd: 1,
    tvlUsd: 1e6,
    volume24hUsd: 1e6,
    priceChange24hPct: 0,
    feeRatePct: 0.04,
    feeAprPct: apr,
    isDefault: false,
    guard: { verdict: 'ok', reasons: [] },
    kind: baseSymbol,
    blurb: '',
  }
}

const featured = [pool('cbBTC / USDC', CBBTC, 'cbBTC', 60, 50_000), pool('SOL / USDC', SOL, 'SOL', 70, 150)]

function position(over: Partial<PositionView>): PositionView {
  return {
    positionMint: 'pos1',
    pool: 'pool-cbBTC',
    label: 'cbBTC/USDC',
    tokenA: { mint: CBBTC, symbol: 'cbBTC', decimals: 8, priceUsd: 50_000, amount: 0.0002, valueUsd: 10 },
    tokenB: { mint: USDC, symbol: 'USDC', decimals: 6, priceUsd: 1, amount: 10, valueUsd: 10 },
    tickLower: 0,
    tickUpper: 1,
    price: 50_000,
    lowerPrice: 45_000,
    upperPrice: 55_000,
    status: 'in-range',
    edge: { d: 0.5, nearEdge: false, nearestEdge: 'lower', toLowerPct: -10, toUpperPct: 10 },
    fees: { feeOwedARaw: '0', feeOwedBRaw: '0', feeA: 0, feeB: 0, valueUsd: 0, live: true },
    valueUsd: 20,
    riskLine: '',
    ...over,
  }
}

describe('advisor', () => {
  it('prices wallet tokens with the featured pools and drops unknown ones', () => {
    const h = holdingsFrom({ [SOL]: 2, [USDC]: 50, unknown: 5 }, featured)
    expect(h.map((x) => [x.symbol, x.usd])).toEqual([
      ['SOL', 300],
      ['USDC', 50],
    ])
  })

  it('puts an out-of-range position first', () => {
    const out = advise({
      positions: [position({ status: 'below-range' })],
      holdings: holdingsFrom({ [USDC]: 100 }, featured),
      featured,
    })
    expect(out[0].id).toBe('out:pos1')
    expect(out[0].cta.href).toBe('/position/pos1?action=rebalance')
  })

  it('suggests the token the user holds, then the best pool for idle USDC', () => {
    const out = advise({ positions: [], holdings: holdingsFrom({ [SOL]: 2, [USDC]: 100 }, featured), featured })
    expect(out.map((x) => x.id)).toEqual([`hold:${SOL}`, 'idle-usdc'])
    expect(out[1].cta.href).toBe('/plan/pool-SOL') // 70 % beats 60 %
    expect(out[1].body).toContain('about $0.19 a day') // 100 × 70 % / 365
  })

  it('ignores dust and stays quiet for an empty wallet', () => {
    expect(advise({ positions: [], holdings: holdingsFrom({ [USDC]: 2 }, featured), featured })).toEqual([])
  })

  it('computes a daily figure only when the APR is known', () => {
    expect(perDay(365, 10)).toBeCloseTo(0.1)
    expect(perDay(100, null)).toBeNull()
  })
})
