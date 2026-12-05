import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { ReadAccounts } from '../tx-check'

const root = (p: string) => fileURLToPath(new URL(`../../../fixtures/${p}`, import.meta.url))
const recording = JSON.parse(readFileSync(root('solana-rpc-recording.json'), 'utf8')) as Record<string, any>

/** What the phone's RPC would answer, taken from the recorded read-only mainnet responses. */
export const recordedAccounts = new Map<string, { owner: string; data: Uint8Array } | null>()
for (const [k, v] of Object.entries(recording)) {
  const sp = k.indexOf(' ')
  const method = k.slice(0, sp)
  const params = JSON.parse(k.slice(sp + 1))
  const put = (a: string, acc: any) =>
    recordedAccounts.set(a, acc ? { owner: acc.owner, data: Uint8Array.from(Buffer.from(acc.data[0], 'base64')) } : null)
  if (method === 'getMultipleAccounts') (params[0] as string[]).forEach((a, i) => put(a, v.value[i]))
  if (method === 'getAccountInfo' && Array.isArray(v.value?.data)) put(params[0], v.value)
}
export const readRecorded: ReadAccounts = async (addrs) => addrs.map((a) => recordedAccounts.get(a) ?? null)
