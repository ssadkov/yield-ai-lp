import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { base64ToBytesSafe } from '@core/tx/inspect'
import { collectFeeIndexes, collectedFees, sumCollected } from '../collected'

const fx = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../fixtures/rebalance-close-live.json', import.meta.url)), 'utf8'),
) as { txId: string; wireBase64: string; innerInstructions: Parameters<typeof sumCollected>[0] }

const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

describe('collected fees from a confirmed transaction (live rebalance close)', () => {
  const wire = base64ToBytesSafe(fx.wireBase64)

  it('finds the collect_fees instruction only', () => {
    expect(collectFeeIndexes(wire)).toEqual([3])
  })

  it('sums the fee transfers, not the withdrawn principal', () => {
    const c = sumCollected(fx.innerInstructions, collectFeeIndexes(wire))
    expect(c[CBBTC]).toBe(283n) // 0.00000283 cbBTC
    expect(c[USDC]).toBe(133156n) // 0.133156 USDC
  })

  it('reads the transaction and skips ones without a collect', async () => {
    const seen: string[] = []
    const c = await collectedFees([{ wire, txId: fx.txId }], async (id) => {
      seen.push(id)
      return { meta: { innerInstructions: fx.innerInstructions } }
    })
    expect(seen).toEqual([fx.txId])
    expect(c).toEqual({ [CBBTC]: 283n, [USDC]: 133156n })
  })

  it('returns nothing when the transaction is not found yet', async () => {
    expect(await collectedFees([{ wire, txId: fx.txId }], async () => null)).toEqual({})
  })
})
