import { assertSignedAsChecked, partialSign, txIdOf, type DeviceKey } from './sign'
import type { Journal, JournalEntry } from './journal'
import type { CheckedTx } from './tx-check'

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

export interface ExecuteDeps {
  journal: Journal
  signTransactions: (payloads: Uint8Array[]) => Promise<Uint8Array[]>
  send: (base64: string) => Promise<string>
  /** `signedBase64` lets the caller re-send while it waits (dropped transactions). */
  waitForConfirmation: (txId: string, signedBase64: string) => Promise<'confirmed' | 'failed' | 'timeout'>
  onProgress?: (text: string) => void
}

export interface ExecuteInput {
  action: string
  pool: string
  positionMint?: string
  expiresAt: string
  /** Transactions that passed the SPEC §7 check. */
  txs: (Pick<CheckedTx, 'bytes'> & { label: string })[]
  opening?: JournalEntry['opening']
  deviceKey?: DeviceKey
}

/**
 * Journal → device partial-sign → wallet sign → verify the wallet did not change anything →
 * journal the signed bytes → send in order, each confirmed before the next.
 */
export async function executeSigned(input: ExecuteInput, deps: ExecuteDeps): Promise<JournalEntry> {
  const { journal } = deps
  if (Date.parse(input.expiresAt) < Date.now()) throw new Error('These transactions expired. Prepare them again.')
  const entry = await journal.begin(
    input.action,
    input.pool,
    input.expiresAt,
    input.txs.map((t) => t.label),
    input.positionMint,
  )
  if (input.action === 'open' && input.opening) entry.opening = input.opening
  let signed: Uint8Array[]
  try {
    const prepared: Uint8Array[] = []
    for (const t of input.txs) prepared.push(input.deviceKey ? await partialSign(t.bytes, input.deviceKey) : t.bytes)
    deps.onProgress?.('Waiting for your wallet…')
    signed = await deps.signTransactions(prepared)
    if (signed.length !== prepared.length)
      throw new Error('The wallet returned a different number of transactions. Nothing was sent.')
    signed.forEach((sig, i) => assertSignedAsChecked(prepared[i]!, sig))
  } catch (e) {
    entry.status = 'discarded'
    entry.note = e instanceof Error ? e.message : 'Signing cancelled'
    await journal.upsert(entry)
    throw e
  }
  entry.txs = entry.txs.map((t, i) => ({
    ...t,
    signedBase64: toBase64(signed[i]!),
    txId: txIdOf(signed[i]!),
    status: 'pending',
  }))
  entry.status = 'signed'
  await journal.upsert(entry)

  entry.status = 'sending'
  await journal.upsert(entry)
  for (const [i, t] of entry.txs.entries()) {
    deps.onProgress?.(`Sending ${t.label} (${i + 1}/${entry.txs.length})…`)
    try {
      await deps.send(t.signedBase64!)
    } catch (e) {
      t.status = 'failed'
      t.error = e instanceof Error ? e.message : 'send failed'
      entry.status = 'failed'
      entry.note = `${t.label} was rejected by the network: ${t.error}`
      await journal.upsert(entry)
      return entry
    }
    deps.onProgress?.(`Confirming ${t.label}…`)
    const r = await deps.waitForConfirmation(t.txId!, t.signedBase64!)
    if (r === 'confirmed') {
      t.status = 'confirmed'
      await journal.upsert(entry)
      continue
    }
    if (r === 'failed') {
      t.status = 'failed'
      entry.status = 'failed'
      entry.note = `${t.label} failed on chain.`
      await journal.upsert(entry)
      return entry
    }
    // timeout: leave the entry unresolved; it blocks new actions until checked
    entry.note = `${t.label} is not confirmed yet. Check its status before doing anything else.`
    await journal.upsert(entry)
    return entry
  }
  entry.status = 'confirmed'
  await journal.upsert(entry)
  return entry
}

/** Re-check an unresolved entry against the chain. */
export async function resolveEntry(
  entry: JournalEntry,
  statuses: (ids: string[]) => Promise<({ confirmationStatus?: string; err: unknown } | null)[]>,
  journal: Journal,
  now = new Date(),
): Promise<JournalEntry> {
  const ids = entry.txs.map((t) => t.txId).filter((x): x is string => !!x)
  if (ids.length === 0) {
    entry.status = 'expired'
    entry.note = 'Nothing was signed; nothing was sent.'
    await journal.upsert(entry)
    return entry
  }
  const st = await statuses(ids)
  entry.txs.forEach((t, i) => {
    const s = st[i]
    if (s?.err) t.status = 'failed'
    else if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') t.status = 'confirmed'
  })
  if (entry.txs.every((t) => t.status === 'confirmed')) entry.status = 'confirmed'
  else if (entry.txs.some((t) => t.status === 'failed')) entry.status = 'failed'
  else if (Date.parse(entry.expiresAt) + 120_000 < now.getTime()) {
    entry.status = 'expired'
    entry.note = 'The blockhash expired; unconfirmed transactions can no longer land.'
  }
  await journal.upsert(entry)
  return entry
}
