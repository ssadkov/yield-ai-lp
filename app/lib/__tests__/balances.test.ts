import { describe, expect, it } from 'vitest'
import { maxDepositUsd, shortfalls, spendable, walletBalances, WSOL_MINT } from '../balances'

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij'

describe('walletBalances', () => {
  it('sums every token account of a mint and reads SOL', async () => {
    const f = (async (_u: unknown, init: { body: string }) => {
      const { method, params } = JSON.parse(init.body)
      const acc = (amount: string) => ({ account: { data: { parsed: { info: { tokenAmount: { amount } } } } } })
      const result =
        method === 'getBalance'
          ? { value: 56_294_994 }
          : params[1].mint === USDC
            ? { value: [acc('3406056'), acc('1000000')] }
            : { value: [] }
      return { json: async () => ({ result }) }
    }) as unknown as typeof fetch
    const b = await walletBalances('owner', [USDC, CBBTC], f)
    expect(b.lamports).toBe(56_294_994n)
    expect(b.tokens).toEqual({ [USDC]: 4_406_056n, [CBBTC]: 0n })
  })
})

describe('shortfalls', () => {
  const b = { lamports: 56_294_994n, tokens: { [USDC]: 12_334_443n, [CBBTC]: 22_772n } }
  it('flags the token that runs out (the $18/$20 case of 2026-12-05)', () => {
    const r = shortfalls(b, [
      { mint: CBBTC, symbol: 'cbBTC', decimals: 8, needRaw: 22_932n },
      { mint: USDC, symbol: 'USDC', decimals: 6, needRaw: 10_000_000n },
    ])
    expect(r.tokens).toEqual([{ symbol: 'cbBTC', needUi: 0.00022932, haveUi: 0.00022772 }])
    expect(r.lowSol).toBe(false)
  })
  it('warns when SOL is below the reserve', () => {
    expect(shortfalls({ lamports: 4_000_000n, tokens: {} }, []).lowSol).toBe(true)
  })
  it('lets wrapped SOL use native SOL above the reserve', () => {
    expect(spendable({ lamports: 1_010_000_000n, tokens: { [WSOL_MINT]: 5n } }, WSOL_MINT)).toBe(1_000_000_005n)
    expect(spendable({ lamports: 5_000_000n, tokens: {} }, WSOL_MINT)).toBe(0n)
  })
})

describe('maxDepositUsd', () => {
  it('single token = its value minus 1 %', () => {
    expect(maxDepositUsd({ deposit: 'B', haveAUsd: 10, haveBUsd: 12.33, shareA: 0.5 })).toBe(12.2)
  })
  it('both tokens = where the scarcer side runs out', () => {
    // $9.98 of cbBTC and $12.33 of USDC at a 50/50 split → cbBTC limits at ~$19.96.
    expect(maxDepositUsd({ deposit: 'both', haveAUsd: 9.98, haveBUsd: 12.33, shareA: 0.5 })).toBe(19.76)
  })
  it('handles a one-sided range', () => {
    expect(maxDepositUsd({ deposit: 'both', haveAUsd: 0, haveBUsd: 50, shareA: 0 })).toBe(49.5)
  })
})
