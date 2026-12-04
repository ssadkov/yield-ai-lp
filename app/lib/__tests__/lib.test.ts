import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { base64ToBytesSafe, parseTransaction } from '@core/tx/inspect'
import { checkResponse } from '../tx-check'
import { Journal, type KeyValue } from '../journal'
import { executeSigned, resolveEntry } from '../execute'
import { deepLinkToPath } from '../deep-link'
import { createApi, ApiRequestError } from '../api'
import { rawFromUi, usd, pct, days } from '../format'
import type { TxResponse } from '../types'

const fx = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../fixtures/server-tx-responses.json', import.meta.url)), 'utf8'),
) as { rec: Record<string, any>; claim: TxResponse; open: TxResponse; rebalance: TxResponse }
const REC = fx.rec
const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

function collected(r: TxResponse): Record<string, bigint> {
  const out: Record<string, bigint> = {}
  for (const [m, v] of Object.entries((r.summary.collectedRaw as Record<string, string>) ?? {})) out[m] = BigInt(v)
  return out
}

const claimCtx = (feeRecipient: string) => ({
  owner: REC.owner,
  pool: REC.pool,
  tokenMints: [CBBTC, USDC],
  positionMints: [REC.positionMint],
  extraSigners: [],
  collectedRaw: collected(fx.claim),
  feeRecipient,
  feeBpsMax: 1000,
})

describe('transaction check on the phone (SPEC §7/§8)', () => {
  it('accepts the server claim when the pinned recipient matches', async () => {
    const r = await checkResponse(fx.claim, claimCtx(REC.feeRecipient))
    expect(r.violations).toEqual([])
    expect(r.ok).toBe(true)
    expect(r.txs[0]!.result.feeTransfers).toHaveLength(2)
  })
  it('refuses the fee when the app pins another recipient or a lower share', async () => {
    const other = await checkResponse(fx.claim, claimCtx('11111111111111111111111111111112'))
    expect(other.ok).toBe(false)
    expect(other.violations.join(' ')).toMatch(/unknown account/)
    const lower = await checkResponse(fx.claim, { ...claimCtx(REC.feeRecipient), feeBpsMax: 500 })
    expect(lower.ok).toBe(false)
    expect(lower.violations.join(' ')).toMatch(/exceeds/)
    const none = await checkResponse(fx.claim, { ...claimCtx(''), feeRecipient: '' })
    expect(none.ok).toBe(false)
  })
  it('refuses when the wallet is not the owner', async () => {
    const r = await checkResponse(fx.claim, { ...claimCtx(REC.feeRecipient), owner: REC.feeRecipient })
    expect(r.ok).toBe(false)
  })
  it('open: allows exactly the device-generated mint as extra signer', async () => {
    const ctx = {
      owner: REC.owner,
      pool: REC.pool,
      tokenMints: [CBBTC, USDC],
      positionMints: [REC.newMint],
      extraSigners: [REC.newMint],
      collectedRaw: {},
      feeRecipient: REC.feeRecipient,
      feeBpsMax: 1000,
    }
    expect((await checkResponse(fx.open, ctx)).violations).toEqual([])
    const noKey = await checkResponse(fx.open, { ...ctx, extraSigners: [] })
    expect(noKey.ok).toBe(false)
    expect(noKey.violations.join(' ')).toMatch(/unknown signer|unexpected signer/)
  })
  it('rebalance passes with old + new position refs', async () => {
    const r = await checkResponse(fx.rebalance, {
      owner: REC.owner,
      pool: REC.pool,
      tokenMints: [CBBTC, USDC],
      positionMints: [REC.positionMint, REC.newMint],
      extraSigners: [REC.newMint],
      collectedRaw: collected(fx.rebalance),
      feeRecipient: REC.feeRecipient,
      feeBpsMax: 1000,
    })
    expect(r.violations).toEqual([])
  })
})

class MemKV implements KeyValue {
  m = new Map<string, string>()
  async getItem(k: string) {
    return this.m.get(k) ?? null
  }
  async setItem(k: string, v: string) {
    this.m.set(k, v)
  }
}

describe('journal + execute', () => {
  const tx = base64ToBytesSafe(fx.claim.transactions[0]!)
  const fakeWallet = async (payloads: Uint8Array[]) =>
    payloads.map((p) => {
      const out = p.slice()
      out.fill(7, 1, 65) // owner signature slot
      return out
    })
  const future = new Date(Date.now() + 60_000).toISOString()

  it('signs, journals signed bytes before sending, confirms', async () => {
    const kv = new MemKV()
    const j = new Journal(kv)
    const sent: string[] = []
    const entry = await executeSigned(
      { action: 'claim', pool: REC.pool, expiresAt: future, txs: [{ bytes: tx, label: 'claim' }] },
      {
        journal: j,
        signTransactions: fakeWallet,
        send: async (b64) => {
          const stored = (await j.all())[0]!
          expect(stored.status).toBe('sending')
          expect(stored.txs[0]!.signedBase64).toBe(b64) // journaled before send
          sent.push(b64)
          return 'sig'
        },
        waitForConfirmation: async () => 'confirmed',
      },
    )
    expect(entry.status).toBe('confirmed')
    expect(sent).toHaveLength(1)
    expect(await j.unresolved()).toEqual([])
  })

  it('a wallet that changes the message is rejected and nothing is sent', async () => {
    const j = new Journal(new MemKV())
    let sends = 0
    await expect(
      executeSigned(
        { action: 'claim', pool: REC.pool, expiresAt: future, txs: [{ bytes: tx, label: 'claim' }] },
        {
          journal: j,
          signTransactions: async (p) => {
            const out = (await fakeWallet(p))[0]!
            out[out.length - 1] ^= 1
            return [out]
          },
          send: async () => {
            sends++
            return 'x'
          },
          waitForConfirmation: async () => 'confirmed',
        },
      ),
    ).rejects.toThrow(/changed the transaction/)
    expect(sends).toBe(0)
    expect((await j.all())[0]!.status).toBe('discarded')
  })

  it('an unconfirmed send blocks the next action until resolved', async () => {
    const j = new Journal(new MemKV())
    const e = await executeSigned(
      { action: 'claim', pool: REC.pool, expiresAt: future, txs: [{ bytes: tx, label: 'claim' }] },
      { journal: j, signTransactions: fakeWallet, send: async () => 'x', waitForConfirmation: async () => 'timeout' },
    )
    expect(e.status).toBe('sending')
    await expect(j.begin('claim', REC.pool, future, ['claim'])).rejects.toThrow(/not resolved/)
    const resolved = await resolveEntry(e, async () => [{ confirmationStatus: 'confirmed', err: null }], j)
    expect(resolved.status).toBe('confirmed')
    expect(await j.unresolved()).toEqual([])
  })

  it('expired transactions are not signed', async () => {
    const j = new Journal(new MemKV())
    await expect(
      executeSigned(
        {
          action: 'claim',
          pool: REC.pool,
          expiresAt: new Date(Date.now() - 1000).toISOString(),
          txs: [{ bytes: tx, label: 'claim' }],
        },
        {
          journal: j,
          signTransactions: fakeWallet,
          send: async () => 'x',
          waitForConfirmation: async () => 'confirmed',
        },
      ),
    ).rejects.toThrow(/expired/)
  })

  it('fixture tx is parseable', () => {
    expect(parseTransaction(tx).feePayer).toBe(REC.owner)
  })
})

describe('deep links, api client, format', () => {
  it('maps only known alert links', () => {
    expect(deepLinkToPath(`yieldailp://position/${REC.positionMint}?action=rebalance`)).toBe(
      `/position/${REC.positionMint}?action=rebalance`,
    )
    expect(deepLinkToPath('yieldailp://positions')).toBe('/positions')
    expect(deepLinkToPath('yieldailp://evil/../x')).toBeNull()
    expect(deepLinkToPath('https://example.com')).toBeNull()
  })
  it('api client surfaces server errors', async () => {
    const api = createApi(
      'http://srv',
      (async () =>
        new Response(JSON.stringify({ error: 'nope', coingecko: { reason: 'rate-limited' } }), {
          status: 503,
        })) as typeof fetch,
    )
    await expect(api.pool(REC.pool)).rejects.toBeInstanceOf(ApiRequestError)
    const down = createApi('http://srv', (async () => {
      throw new Error('offline')
    }) as typeof fetch)
    await expect(down.positions(REC.owner)).rejects.toThrow(/Cannot reach/)
  })
  it('formats', () => {
    expect(rawFromUi(1.5, 6)).toBe('1500000')
    expect(rawFromUi(-1, 6)).toBe('0')
    expect(usd(1234.5)).toBe('$1,234.50')
    expect(pct(3.14159, 1, true)).toBe('+3.1 %')
    expect(days(0.5)).toBe('12 h')
  })
})
