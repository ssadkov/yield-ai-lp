import { journal } from './use-journal'
import { getTransaction, mintOrigin } from './rpc'
import type { PositionView } from './types'
import { openingTransfers } from './opening'

/** Only use an opening signed by this owner. No cost basis guesses for transferred positions. */
export async function readOpening(owner: string, p: PositionView) {
  const entry = (await journal.all()).find(
    (e) => e.status === 'confirmed' && e.action === 'open' && e.positionMint === p.positionMint && e.pool === p.pool,
  )
  const saved = entry?.opening?.owner === owner ? entry.opening : undefined
  const ids = entry?.txs.map((t) => t.txId).filter((id): id is string => !!id) ?? []
  if (!ids.length) {
    const sig = await mintOrigin(p.positionMint)
    if (sig) ids.push(sig)
  }
  for (const id of ids.reverse()) {
    const tx = await getTransaction(id)
    const amounts = openingTransfers(tx, p, owner, saved?.prices)
    if (amounts) return amounts
  }
  return null
}
