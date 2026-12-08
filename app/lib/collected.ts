import { parseTransaction } from '@core/tx/inspect'

const WHIRLPOOL = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'
// Anchor discriminators of collect_fees / collect_fees_v2 (same as ORCA_ALLOWED_IX).
const COLLECT_FEES = new Set(['a498cf631eba13b6', 'cf755fbfe5b4e20f'])

function hex8(d: Uint8Array): string {
  let s = ''
  for (let i = 0; i < 8; i++) s += (d[i] ?? 0).toString(16).padStart(2, '0')
  return s
}

/** Outer instruction indexes that collect position fees. */
export function collectFeeIndexes(wire: Uint8Array): number[] {
  return parseTransaction(wire)
    .instructions.map((ix, i) => (ix.programId === WHIRLPOOL && COLLECT_FEES.has(hex8(ix.data)) ? i : -1))
    .filter((i) => i >= 0)
}

type ParsedInner = {
  index: number
  instructions: Array<{ parsed?: { type?: string; info?: { mint?: string; tokenAmount?: { amount?: string } } } }>
}

/** Sum the token transfers made by the collect-fee instructions of a confirmed transaction. */
export function sumCollected(inner: ParsedInner[] | null | undefined, indexes: number[]): Record<string, bigint> {
  const out: Record<string, bigint> = {}
  for (const g of inner ?? []) {
    if (!indexes.includes(g.index)) continue
    for (const ix of g.instructions) {
      const info = ix.parsed?.type === 'transferChecked' ? ix.parsed.info : undefined
      if (!info?.mint || !info.tokenAmount?.amount) continue
      out[info.mint] = (out[info.mint] ?? 0n) + BigInt(info.tokenAmount.amount)
    }
  }
  return out
}

/**
 * Fees actually collected by confirmed transactions, from the chain (not the pre-sign estimate).
 * `getTx` returns the jsonParsed transaction; transactions without a collect instruction are skipped.
 */
export async function collectedFees(
  txs: Array<{ wire: Uint8Array; txId: string }>,
  getTx: (id: string) => Promise<unknown>,
): Promise<Record<string, bigint>> {
  const total: Record<string, bigint> = {}
  for (const t of txs) {
    const idx = collectFeeIndexes(t.wire)
    if (!idx.length) continue
    const tx = (await getTx(t.txId)) as { meta?: { innerInstructions?: ParsedInner[] } } | null
    for (const [mint, raw] of Object.entries(sumCollected(tx?.meta?.innerInstructions, idx)))
      total[mint] = (total[mint] ?? 0n) + raw
  }
  return total
}
