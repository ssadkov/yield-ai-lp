import { base58Decode } from '@core/chain/base58'
import type { PositionView } from './types'

const WHIRLPOOL = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'
const INCREASE = new Set(['2e9cf3760dcdfbb2', '851d59df45eeb00a', 'effb097cd2c6352b'])

type Instruction = {
  programId: string
  accounts?: string[]
  data?: string
  parsed?: {
    type: string
    info?: { mint: string; authority: string; tokenAmount?: { amount: string; decimals: number } }
  }
}
interface ParsedOpen {
  transaction?: { message: { instructions: Instruction[] } }
  meta?: { err: unknown; innerInstructions?: { index: number; instructions: Instruction[] }[] }
}
export type Opening = { amountA: number; amountB: number; usdAtPlan: number | null }

/** Only transfers inside Orca's liquidity instruction count. Exclude swaps, rent and unrelated transfers. */
export function openingTransfers(
  tx: unknown,
  p: Pick<PositionView, 'pool' | 'tokenA' | 'tokenB'>,
  owner: string,
  prices?: Record<string, number | null>,
): Opening | null {
  const { meta, transaction } = (tx ?? {}) as ParsedOpen
  if (!meta || meta.err !== null || !transaction?.message || !meta.innerInstructions) return null
  const a = p.tokenA,
    b = p.tokenB
  const sums = new Map<string, bigint>()
  for (const inner of meta.innerInstructions) {
    const ix = transaction.message.instructions[inner.index]
    if (!ix?.data || ix.programId !== WHIRLPOOL || !ix.accounts?.includes(p.pool)) continue
    const tag = Array.from(base58Decode(ix.data).slice(0, 8), (v) => v.toString(16).padStart(2, '0')).join('')
    if (!INCREASE.has(tag)) continue
    for (const transfer of inner.instructions) {
      if (transfer.parsed?.type === 'transfer') return null
      if (transfer.parsed?.type !== 'transferChecked') continue
      const t = transfer.parsed.info
      if (!t?.tokenAmount || t.authority !== owner) return null
      const token = t.mint === a.mint ? a : t.mint === b.mint ? b : null
      if (!token || token.decimals !== t.tokenAmount.decimals || !/^\d+$/.test(t.tokenAmount.amount)) return null
      sums.set(t.mint, (sums.get(t.mint) ?? 0n) + BigInt(t.tokenAmount.amount))
    }
  }
  if (!sums.has(a.mint) && !sums.has(b.mint)) return null
  const amountA = Number(sums.get(a.mint) ?? 0n) / 10 ** a.decimals
  const amountB = Number(sums.get(b.mint) ?? 0n) / 10 ** b.decimals
  if (!(amountA + amountB > 0)) return null
  const pa = prices?.[a.mint],
    pb = prices?.[b.mint]
  const hasPriceA = amountA === 0 || (pa != null && pa > 0)
  const hasPriceB = amountB === 0 || (pb != null && pb > 0)
  return {
    amountA,
    amountB,
    usdAtPlan: hasPriceA && hasPriceB ? amountA * (pa ?? 0) + amountB * (pb ?? 0) : null,
  }
}
