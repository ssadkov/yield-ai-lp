import { describe, it, expect, vi } from 'vitest'
import { FEATURED_POOLS } from '@core/config'
import { base58Encode } from '@core/chain/base58'
import { currentSelection, feeText, feeRate, parseBudget, priceRisk, gold } from '../opportunities'
import { openingTransfers } from '../opening'
import type { FeaturedResponse, FeaturedRow, PositionView } from '../types'
import { runTool } from '../ai/tools'
import type { Api } from '../api'

describe('opportunity comparison', () => {
  it('keeps risk boundaries and missing observations explicit', () => {
    expect([0, 0.0099, 0.01, 0.029, 0.03, NaN, -1, null].map(priceRisk)).toEqual([
      'Lower',
      'Lower',
      'Medium',
      'Medium',
      'High',
      null,
      null,
      null,
    ])
    expect(feeRate(null)).toBe('—')
    expect(feeRate(0.02)).toBe('<0.1%')
    expect(feeText(null)).toBe('—')
    expect(feeText(0.002)).toBe('<$0.01')
    expect(feeText(0)).toBe('$0.00')
  })
  it('does not turn a decimal comma or negative input into an inflated deposit', () => {
    expect(parseBudget('10,50')).toBe(10.5)
    expect(parseBudget('-10')).toBeNaN()
    expect(parseBudget('1,002.34')).toBeNaN()
  })
  const row = (address: string) =>
    ({ address, baseSymbol: 'GLDx', guard: { verdict: 'warn', reasons: [] } }) as unknown as FeaturedRow
  const meta = { asOf: '2026-12-13T17:08:00Z', sources: [] }
  const feed: FeaturedResponse = {
    ...meta,
    pools: FEATURED_POOLS.map((p) => row(p === gold ? 'old-syrup' : p.address)),
  }
  it('pins the exact new pool, never an impostor, and avoids duplicate lookups', async () => {
    const lookup = vi.fn(async () => ({ ...meta, pools: [row('wrong'), row(gold.address)] }))
    const next = await currentSelection(feed, lookup)
    expect(next.pools.map((p) => p.address)).toEqual(FEATURED_POOLS.map((f) => f.address))
    await currentSelection(next, lookup)
    expect(lookup).toHaveBeenCalledTimes(1)
    const result = await runTool('find_pools', '{"token":"featured"}', { api: { featured: async () => next } as Api })
    expect(JSON.parse(result.content).data[2].pool).toBe(gold.address)
  })
  it('keeps three genuine rows if the optional market is missing', async () => {
    expect(
      (
        await currentSelection(feed, async () => {
          throw new Error('offline')
        })
      ).pools,
    ).toHaveLength(3)
    expect((await currentSelection(feed, async () => ({ ...meta, pools: [row('lookalike')] }))).pools).toHaveLength(3)
  })
})

describe('confirmed opening liquidity', () => {
  const pool = { pool: 'pool', tokenA: { mint: 'a', decimals: 2 }, tokenB: { mint: 'b', decimals: 2 } } as PositionView
  const deposit = {
    programId: 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc',
    accounts: ['pool'],
    data: base58Encode(Uint8Array.from([0x85, 0x1d, 0x59, 0xdf, 0x45, 0xee, 0xb0, 0x0a])),
  }
  const transfer = (mint: string, amount: string) => ({
    parsed: { type: 'transferChecked', info: { authority: 'wallet', mint, tokenAmount: { amount, decimals: 2 } } },
  })
  const tx = {
    transaction: { message: { instructions: [{ ...deposit, data: '11111111' }, deposit] } },
    meta: {
      err: null,
      innerInstructions: [
        { index: 0, instructions: [transfer('b', '900')] },
        { index: 1, instructions: [transfer('a', '150'), transfer('b', '300')] },
      ],
    },
  }
  it('uses only liquidity inputs, excluding an earlier swap', () => {
    expect(openingTransfers(tx, pool, 'wallet', { a: 2, b: 1 })).toEqual({ amountA: 1.5, amountB: 3, usdAtPlan: 6 })
    expect(openingTransfers(tx, pool, 'wallet')?.usdAtPlan).toBeNull()
  })
  it('supports single-sided liquidity deposits and requires price only for non-zero sides', () => {
    const singleSided = {
      transaction: { message: { instructions: [deposit] } },
      meta: { err: null, innerInstructions: [{ index: 0, instructions: [transfer('b', '300')] }] },
    }
    expect(openingTransfers(singleSided, pool, 'wallet', { a: null, b: 1 })).toEqual({
      amountA: 0,
      amountB: 3,
      usdAtPlan: 3,
    })
    expect(openingTransfers(singleSided, pool, 'wallet', { a: 2, b: null })?.usdAtPlan).toBeNull()
  })
  it('does not attribute unrelated or failed activity to the position', () => {
    expect(openingTransfers(tx, pool, 'another')).toBeNull()
    expect(openingTransfers(tx, { ...pool, pool: 'other' }, 'wallet')).toBeNull()
    expect(openingTransfers({ ...tx, meta: { ...tx.meta, err: 'fail' } }, pool, 'wallet')).toBeNull()
    expect(openingTransfers(null, pool, 'wallet')).toBeNull()
  })
})
