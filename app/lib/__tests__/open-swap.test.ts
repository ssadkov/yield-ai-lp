import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkResponse } from '../tx-check'
import type { TxResponse } from '../types'

// Found on the emulator 2026-12-05: a single-token open of 1000 USDC came back as two transactions
// (swap, then open) and the swap was blocked for not touching the new position.
const fx = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../fixtures/server-tx-open-swap-live.json', import.meta.url)), 'utf8'),
) as { request: Record<string, any>; response: TxResponse }
const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const ctx = {
  owner: fx.request.owner,
  pool: fx.request.pool,
  tokenMints: [CBBTC, USDC],
  positionMints: [fx.request.positionMint],
  extraSigners: [fx.request.positionMint],
}

describe('swap-first open (two transactions)', () => {
  it('passes: the swap tx needs no position reference when the open tx has one', async () => {
    expect(fx.response.transactions).toHaveLength(2)
    const r = await checkResponse(fx.response, ctx)
    expect(r.violations).toEqual([])
    expect(r.txs.map((t) => t.result.referencesPosition)).toEqual([false, true])
  })

  it('a bundle of only the swap is blocked: nothing references the chosen position', async () => {
    const r = await checkResponse({ ...fx.response, transactions: [fx.response.transactions[0]!] }, ctx)
    expect(r.ok).toBe(false)
    expect(r.violations).toContain('no transaction references the chosen position')
  })

  it('the swap still has to be on the chosen pool', async () => {
    const r = await checkResponse(fx.response, { ...ctx, pool: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE' })
    expect(r.ok).toBe(false)
    expect(r.violations.join(' ')).toMatch(/tx 1: an Orca instruction references a different pool or position/)
  })
})
