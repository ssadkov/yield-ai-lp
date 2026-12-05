import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { decodeWhirlpool } from '@core/chain/accounts'
import { base64ToBytesSafe } from '@core/tx/inspect'
import { checkResponse, positionFeesFromChain } from '../tx-check'
import type { TxResponse } from '../types'
import { readRecorded, recordedAccounts } from './recorded'

const fx = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../fixtures/server-tx-responses.json', import.meta.url)), 'utf8'),
) as { rec: Record<string, any>; claim: TxResponse }
const REC = fx.rec
const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

const claimCtx = {
  owner: REC.owner,
  pool: REC.pool,
  tokenMints: [CBBTC, USDC],
  positionMints: [REC.positionMint],
  extraSigners: [],
  feeRecipient: REC.feeRecipient,
  feeBpsMax: 1000,
  readAccounts: readRecorded,
}

function u64le(n: bigint): Uint8Array {
  const out = new Uint8Array(8)
  for (let i = 0; i < 8; i += 1) out[i] = Number((n >> BigInt(8 * i)) & 0xffn)
  return out
}

function indexOfBytes(hay: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) if (hay[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

const toB64 = (b: Uint8Array) => Buffer.from(b).toString('base64')

describe('Yield AI fee cap comes from the chain, not from the server (SPEC §8)', () => {
  it('the phone computes the same uncollected fees as the Orca SDK on the server', async () => {
    const w = decodeWhirlpool(recordedAccounts.get(REC.pool)!.data, REC.pool)
    const fees = await positionFeesFromChain({ pool: REC.pool, positionMints: [REC.positionMint] }, w, readRecorded)
    const quoted = fx.claim.summary.collectedRaw as Record<string, string>
    expect(fees.a.toString()).toBe(quoted[w.tokenMintA])
    expect(fees.b.toString()).toBe(quoted[w.tokenMintB])
    expect(fees.a + fees.b).toBeGreaterThan(0n)
  })

  it('a server that inflates its quote and takes more than 10 % is blocked', async () => {
    const transfers = (fx.claim.summary.yieldAiFee as any).transfers as Array<{ mint: string; amountRaw: string }>
    const usdc = transfers.find((t) => t.mint === USDC)!
    const bytes = base64ToBytesSafe(fx.claim.transactions[0]!)
    // transferChecked data = [12, amount u64 LE, decimals]
    const needle = new Uint8Array([12, ...u64le(BigInt(usdc.amountRaw)), 6])
    const at = indexOfBytes(bytes, needle)
    expect(at).toBeGreaterThan(0)
    const tampered = bytes.slice()
    tampered.set(u64le(BigInt(usdc.amountRaw) * 3n), at + 1)
    const inflated = Object.fromEntries(
      Object.entries(fx.claim.summary.collectedRaw as Record<string, string>).map(([k, v]) => [k, String(BigInt(v) * 3n)]),
    )
    const res = { ...fx.claim, transactions: [toB64(tampered)], summary: { ...fx.claim.summary, collectedRaw: inflated } }
    const r = await checkResponse(res, claimCtx)
    expect(r.ok).toBe(false)
    expect(r.violations.join(' ')).toMatch(/exceeds the allowed/)
  })

  it('the honest claim passes and the cap is the on-chain share plus the 2 % margin', async () => {
    const r = await checkResponse(fx.claim, claimCtx)
    expect(r.violations).toEqual([])
    const quoted = BigInt((fx.claim.summary.collectedRaw as Record<string, string>)[USDC]!)
    expect(r.feeCapRaw[USDC]).toBe((quoted * 1000n * 102n) / 1_000_000n)
  })

  it('without an RPC to read the position no fee transfer is allowed', async () => {
    const { readAccounts: _drop, ...noRpc } = claimCtx
    const r = await checkResponse(fx.claim, noRpc)
    expect(r.ok).toBe(false)
    expect(r.violations.join(' ')).toMatch(/exceeds the allowed 0/)
  })
})
