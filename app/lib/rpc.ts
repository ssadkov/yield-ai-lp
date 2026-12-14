import { AppConfig } from '@/constants/app-config'
import { explainRpcError, type RpcErrorBody } from './rpc-errors'

type FetchFn = typeof fetch

async function rpc<T>(method: string, params: unknown[], url = AppConfig.rpcUrl, f: FetchFn = fetch): Promise<T> {
  const res = await f(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const j = (await res.json()) as { result?: T; error?: RpcErrorBody }
  if (j.error) throw new Error(explainRpcError(j.error, `${method} failed`))
  return j.result as T
}

export function sendRawTransaction(base64: string, f?: FetchFn) {
  return rpc<string>(
    'sendTransaction',
    [base64, { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 3 }],
    undefined,
    f,
  )
}

export type SigStatus = { confirmationStatus?: string; err: unknown } | null

export async function signatureStatuses(ids: string[], f?: FetchFn): Promise<SigStatus[]> {
  const r = await rpc<{ value: SigStatus[] }>(
    'getSignatureStatuses',
    [ids, { searchTransactionHistory: true }],
    undefined,
    f,
  )
  return r.value
}

/**
 * Poll until confirmed/finalized, failed, or timeout. Public RPC nodes drop transactions often, so
 * while waiting the same signed bytes are re-sent every other poll (`resend`); a re-send cannot
 * land twice (same signature) and stops mattering once the blockhash expires.
 */
export async function waitForConfirmation(
  id: string,
  timeoutMs = 75_000,
  f?: FetchFn,
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  resend?: () => Promise<unknown>,
): Promise<'confirmed' | 'failed' | 'timeout'> {
  const start = Date.now()
  for (let n = 0; Date.now() - start < timeoutMs; n++) {
    const [s] = await signatureStatuses([id], f).catch(() => [null])
    if (s?.err) return 'failed'
    if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return 'confirmed'
    if (resend && n % 2 === 1) await resend().catch(() => undefined)
    await sleep(2000)
  }
  return 'timeout'
}

/** jsonParsed transaction for the assistant's explain_transaction tool. */
export function getTransaction(signature: string, f?: FetchFn) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) return Promise.reject(new Error('Not a transaction signature'))
  return rpc<unknown>(
    'getTransaction',
    [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }],
    undefined,
    f,
  )
}

/** Raw accounts (owner + data) from the phone's own RPC, for the transaction check. */
export async function readAccounts(
  addrs: string[],
  f?: FetchFn,
): Promise<({ owner: string; data: Uint8Array } | null)[]> {
  const r = await rpc<{ value: ({ owner: string; data: [string, string] } | null)[] }>(
    'getMultipleAccounts',
    [addrs, { encoding: 'base64', commitment: 'confirmed' }],
    undefined,
    f,
  )
  return r.value.map((v) =>
    v ? { owner: v.owner, data: Uint8Array.from(atob(v.data[0]), (c) => c.charCodeAt(0)) } : null,
  )
}

/** Only the mint's initial transaction can establish opening quantities. */
export async function mintOrigin(mint: string) {
  const rows = await rpc<{ signature: string; err: unknown }[]>('getSignaturesForAddress', [
    mint,
    { commitment: 'confirmed', limit: 20 },
  ])
  // A truncated history cannot prove which transaction came first.
  if (!rows.length || rows.length >= 20) return null
  return rows.reverse().find((row) => row.err === null)?.signature ?? null
}
