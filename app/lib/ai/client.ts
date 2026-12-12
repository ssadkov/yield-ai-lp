import { signInFieldsError, signInMessage, type SignInFields } from '@core/ai/siws'
import { AppConfig } from '@/constants/app-config'
import type { ChatReply } from './agent'

export interface AiStatus {
  wallet: string
  allowance: {
    freePerDay: number
    usedToday: number
    feeCredits: number
    feeCreditsUsed: number
    feesPaidUsd: number
    feeTxCount: number
    allowed: boolean
  }
  provider: { configured: boolean; kind: string; model: string | null }
  privacy: { mode: string; e2ee: boolean; text: string }
}

type FetchFn = typeof fetch

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

async function req<T>(f: FetchFn, path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const res = await f(`${AppConfig.apiBase}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      ...init.headers,
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.token ? { 'x-ylp-session': init.token } : {}),
    },
  })
  const j = (await res.json().catch(() => ({ error: `HTTP ${res.status}` }))) as T & { error?: string }
  if (!res.ok) throw Object.assign(new Error(j.error ?? `HTTP ${res.status}`), { status: res.status, body: j })
  return j
}

/**
 * Sign-in: the server sends fields, the app validates them and builds the text itself, the wallet
 * signs it with signMessage. A compromised server cannot get a signature over anything else.
 */
export async function signIn(
  wallet: string,
  signMessage: (message: Uint8Array) => Promise<Uint8Array>,
  f: FetchFn = fetch,
): Promise<{ token: string; expiresAt: number }> {
  const c = await req<SignInFields & { tag: string }>(f, '/api/v1/ai/challenge', {
    method: 'POST',
    body: JSON.stringify({ wallet }),
  })
  if (c.wallet !== wallet) throw new Error('Sign-in challenge is for another wallet')
  const err = signInFieldsError(c)
  if (err) throw new Error(err)
  const signed = await signMessage(new TextEncoder().encode(signInMessage(c)))
  // MWA returns the signed payload (message followed by the 64-byte signature); keep the signature.
  const signature = signed.length > 64 ? signed.slice(-64) : signed
  return req(f, '/api/v1/ai/session', {
    method: 'POST',
    body: JSON.stringify({ ...c, signature: toBase64(signature) }),
  })
}

export function aiStatus(token: string, f: FetchFn = fetch) {
  return req<AiStatus>(f, '/api/v1/ai/status', { token })
}

export function aiChat(
  token: string,
  body: Record<string, unknown>,
  f: FetchFn = fetch,
  headers?: Record<string, string>,
) {
  return req<ChatReply & { allowance: AiStatus['allowance']; privacy: AiStatus['privacy'] }>(f, '/api/v1/ai/chat', {
    method: 'POST',
    body: JSON.stringify(body),
    token,
    headers,
  })
}
