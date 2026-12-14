import type { TxResponse } from './types'
import type { DeviceKey } from './sign'

/** What the Review & sign screen should prepare. Set by Plan / Position screens, read by Review. */
export interface Intent {
  action: 'open' | 'claim' | 'close' | 'rebalance'
  title: string
  pool: string
  tokenMints: string[]
  /** Position(s) this touches; the new one is filled in when the device key is created. */
  positionMints: string[]
  needsDeviceKey: boolean
  /** Builds the unsigned transactions on the server. */
  build: (owner: string, deviceKey?: DeviceKey) => Promise<TxResponse>
  /** Lines shown above the transaction summary (risk text etc.). */
  notes?: string[]
  opening?: { budgetUsd: number; funding: string; daily: number; prices: Record<string, number | null> }
  /** Symbols, decimals and prices of the pool tokens, for amounts on the result screen. */
  tokens?: { mint: string; symbol: string; decimals: number; priceUsd: number | null }[]
}

let current: Intent | null = null
export function setIntent(i: Intent | null) {
  current = i
}
export function getIntent(): Intent | null {
  return current
}
