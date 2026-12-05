import { describe, expect, it } from 'vitest'
import { waitForConfirmation } from '../rpc'

function fakeRpc(confirmAfterPolls: number) {
  let polls = 0
  const sent: string[] = []
  const f = (async (_url: unknown, init: { body: string }) => {
    const { method } = JSON.parse(init.body)
    if (method === 'getSignatureStatuses') {
      polls++
      const v = polls > confirmAfterPolls ? [{ confirmationStatus: 'confirmed', err: null }] : [null]
      return { json: async () => ({ result: { value: v } }) }
    }
    throw new Error('unexpected ' + method)
  }) as unknown as typeof fetch
  return { f, sent, polls: () => polls }
}

describe('waitForConfirmation re-send', () => {
  it('re-sends the signed bytes while the transaction is not seen', async () => {
    const r = fakeRpc(5)
    let resends = 0
    const out = await waitForConfirmation('sig', 60_000, r.f, async () => {}, async () => {
      resends++
    })
    expect(out).toBe('confirmed')
    expect(resends).toBeGreaterThanOrEqual(2)
  })

  it('ignores re-send errors (e.g. already processed)', async () => {
    const r = fakeRpc(3)
    const out = await waitForConfirmation('sig', 60_000, r.f, async () => {}, async () => {
      throw new Error('already processed')
    })
    expect(out).toBe('confirmed')
  })

  it('does not re-send once confirmed on the first poll', async () => {
    const r = fakeRpc(0)
    let resends = 0
    await waitForConfirmation('sig', 60_000, r.f, async () => {}, async () => {
      resends++
    })
    expect(resends).toBe(0)
  })
})
