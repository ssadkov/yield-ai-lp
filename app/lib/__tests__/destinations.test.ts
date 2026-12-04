import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { base58Decode } from '@core/chain/base58'
import { parseTransaction, base64ToBytesSafe } from '@core/tx/inspect'
import { checkResponse, findAta, type ReadAccounts } from '../tx-check'
import type { TxResponse } from '../types'

const root = (p: string) => fileURLToPath(new URL(`../../../fixtures/${p}`, import.meta.url))
const fx = JSON.parse(readFileSync(root('server-tx-responses.json'), 'utf8')) as {
  rec: Record<string, any>
  claim: TxResponse
  open: TxResponse
  rebalance: TxResponse
}
const recording = JSON.parse(readFileSync(root('solana-rpc-recording.json'), 'utf8')) as Record<string, any>
const REC = fx.rec
const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

/** What the phone's RPC would answer, taken from the recorded mainnet responses. */
const accounts = new Map<string, { owner: string; data: Uint8Array } | null>()
for (const [k, v] of Object.entries(recording)) {
  if (!k.startsWith('getMultipleAccounts ')) continue
  const addrs = JSON.parse(k.slice(k.indexOf(' ') + 1))[0] as string[]
  addrs.forEach((a, i) => {
    const acc = v.value[i]
    accounts.set(a, acc ? { owner: acc.owner, data: Uint8Array.from(Buffer.from(acc.data[0], 'base64')) } : null)
  })
}
const readAccounts: ReadAccounts = async (addrs) => addrs.map((a) => accounts.get(a) ?? null)

const collected = (r: TxResponse) =>
  Object.fromEntries(
    Object.entries((r.summary.collectedRaw as Record<string, string>) ?? {}).map(([k, v]) => [k, BigInt(v)]),
  )

const ctx = (r: TxResponse, positionMints: string[], extra: string[]) => ({
  owner: REC.owner,
  pool: REC.pool,
  tokenMints: [CBBTC, USDC],
  positionMints,
  extraSigners: extra,
  collectedRaw: collected(r),
  feeRecipient: REC.feeRecipient,
  feeBpsMax: 1000,
  readAccounts,
})

describe('phone reads pool vaults and account owners before signing', () => {
  it('server-built claim, open and rebalance pass', async () => {
    expect((await checkResponse(fx.claim, ctx(fx.claim, [REC.positionMint], []))).violations).toEqual([])
    expect((await checkResponse(fx.open, ctx(fx.open, [REC.newMint], [REC.newMint]))).violations).toEqual([])
    expect(
      (await checkResponse(fx.rebalance, ctx(fx.rebalance, [REC.positionMint, REC.newMint], [REC.newMint]))).violations,
    ).toEqual([])
  })

  it('a claim whose Orca collect pays into a foreign token account is blocked', async () => {
    const bytes = base64ToBytesSafe(fx.claim.transactions[0]!)
    const tx = parseTransaction(bytes)
    const mine = await findAta(REC.owner, USDC, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
    const foreign = await findAta(REC.feeRecipient, USDC, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
    const idx = tx.staticKeys.indexOf(mine)
    expect(idx).toBeGreaterThan(0)
    const tampered = bytes.slice()
    tampered.set(base58Decode(foreign), tx.messageOffset + 1 + 3 + 1 + 32 * idx)
    let bin = ''
    for (const b of tampered) bin += String.fromCharCode(b)
    const res = { ...fx.claim, transactions: [btoa(bin)] }
    // Even with the real recipient pinned, the Orca instruction itself must not pay a foreign account.
    const r = await checkResponse(res, { ...ctx(fx.claim, [REC.positionMint], []), feeRecipient: '' })
    expect(r.ok).toBe(false)
    expect(r.violations.join(' ')).toMatch(/foreign account|unknown account/)
  })

  it('RPC failure blocks signing instead of skipping the check', async () => {
    const r = await checkResponse(fx.claim, {
      ...ctx(fx.claim, [REC.positionMint], []),
      readAccounts: async () => {
        throw new Error('down')
      },
    })
    expect(r.ok).toBe(false)
    expect(r.violations.join(' ')).toMatch(/could not read the accounts/)
  })
})
