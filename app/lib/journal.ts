/**
 * Local journal of signed transactions (SPEC §7). Signed bytes are written before anything is
 * sent; an unresolved entry blocks new actions so the same intent is never signed twice.
 */
export type JournalStatus = 'signing' | 'signed' | 'sending' | 'confirmed' | 'failed' | 'expired' | 'discarded'

export interface JournalTx {
  label: string
  signedBase64?: string
  txId?: string
  status?: 'pending' | 'confirmed' | 'failed'
  error?: string
}

export interface JournalEntry {
  id: string
  action: string
  pool: string
  positionMint?: string
  createdAt: string
  expiresAt: string
  status: JournalStatus
  txs: JournalTx[]
  opening?: { owner: string; prices: Record<string, number | null> }
  note?: string
}

export interface KeyValue {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
}

const KEY = 'ylp:journal:v1'
const OPEN: JournalStatus[] = ['signing', 'signed', 'sending']

export class Journal {
  constructor(
    private readonly kv: KeyValue,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async all(): Promise<JournalEntry[]> {
    try {
      const raw = await this.kv.getItem(KEY)
      return raw ? (JSON.parse(raw) as JournalEntry[]) : []
    } catch {
      return []
    }
  }
  private async save(entries: JournalEntry[]) {
    await this.kv.setItem(KEY, JSON.stringify(entries.slice(-50)))
  }
  async upsert(e: JournalEntry) {
    const all = await this.all()
    const i = all.findIndex((x) => x.id === e.id)
    if (i >= 0) all[i] = e
    else all.push(e)
    await this.save(all)
  }
  /** Entries that may still land on chain. 'signing' entries past expiry are closed: nothing was sent. */
  async unresolved(): Promise<JournalEntry[]> {
    const all = await this.all()
    let changed = false
    for (const e of all) {
      if (e.status === 'signing' && Date.parse(e.expiresAt) + 90_000 < this.now().getTime()) {
        e.status = 'expired'
        e.note = 'Signing never finished; nothing was sent.'
        changed = true
      }
    }
    if (changed) await this.save(all)
    return all.filter((e) => OPEN.includes(e.status))
  }
  async begin(
    action: string,
    pool: string,
    expiresAt: string,
    labels: string[],
    positionMint?: string,
  ): Promise<JournalEntry> {
    const open = await this.unresolved()
    if (open.length > 0)
      throw new Error('A previous transaction is not resolved yet. Check it on the Positions screen first.')
    const e: JournalEntry = {
      id: `${action}-${this.now().getTime()}`,
      action,
      pool,
      positionMint,
      createdAt: this.now().toISOString(),
      expiresAt,
      status: 'signing',
      txs: labels.map((label) => ({ label })),
    }
    await this.upsert(e)
    return e
  }
}
