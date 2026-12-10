import { AppConfig } from '@/constants/app-config'

export const WSOL_MINT = 'So11111111111111111111111111111111111111112'
/** Kept aside for rent of the new position accounts and network fees (estimate, not a quote). */
export const SOL_RESERVE_LAMPORTS = 10_000_000n // 0.01 SOL

export interface WalletBalances {
  lamports: bigint
  /** Raw amount per mint across all of the owner's token accounts (Token and Token-2022). */
  tokens: Record<string, bigint>
}

type FetchFn = typeof fetch

async function rpc<T>(method: string, params: unknown[], f: FetchFn): Promise<T> {
  const res = await f(AppConfig.rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const j = (await res.json()) as { result?: T; error?: { message?: string } }
  if (j.error) throw new Error(j.error.message ?? `${method} failed`)
  return j.result as T
}

type TokenAccounts = {
  value: Array<{ account: { data: { parsed: { info: { tokenAmount: { amount: string; decimals?: number } } } } } }>
}

/** SOL and token balances of `owner` for `mints`, read from the phone's own RPC. */
export async function walletBalances(owner: string, mints: string[], f: FetchFn = fetch): Promise<WalletBalances> {
  const [sol, ...perMint] = await Promise.all([
    rpc<{ value: number }>('getBalance', [owner, { commitment: 'confirmed' }], f),
    ...mints.map((mint) =>
      rpc<TokenAccounts>(
        'getTokenAccountsByOwner',
        [owner, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
        f,
      ),
    ),
  ])
  const tokens: Record<string, bigint> = {}
  mints.forEach((mint, i) => {
    const accs = (perMint[i] as TokenAccounts).value
    tokens[mint] = accs.reduce((sum, a) => sum + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n)
  })
  return { lamports: BigInt((sol as { value: number }).value), tokens }
}

/** What a deposit can use of a token: wrapped SOL also counts native SOL above the reserve. */
export function spendable(b: WalletBalances, mint: string): bigint {
  const t = b.tokens[mint] ?? 0n
  if (mint !== WSOL_MINT) return t
  const free = b.lamports - SOL_RESERVE_LAMPORTS
  return t + (free > 0n ? free : 0n)
}

export interface DepositNeed {
  mint: string
  symbol: string
  decimals: number
  needRaw: bigint
}

export interface Shortfall {
  symbol: string
  needUi: number
  haveUi: number
}

/** Tokens the wallet lacks for this deposit, plus a SOL warning below the reserve. */
export function shortfalls(b: WalletBalances, needs: DepositNeed[]): { tokens: Shortfall[]; lowSol: boolean } {
  const tokens: Shortfall[] = []
  for (const n of needs) {
    if (n.needRaw <= 0n) continue
    const have = spendable(b, n.mint)
    if (have < n.needRaw)
      tokens.push({
        symbol: n.symbol,
        needUi: Number(n.needRaw) / 10 ** n.decimals,
        haveUi: Number(have) / 10 ** n.decimals,
      })
  }
  return { tokens, lowSol: b.lamports < SOL_RESERVE_LAMPORTS }
}

/**
 * Largest USD amount the wallet covers. Single token: its value. Both tokens: the amount at which
 * one side runs out, given the plan's split (`shareA` = USD share of token A). 1 % kept for
 * slippage and price moves.
 */
export function maxDepositUsd(p: {
  deposit: 'both' | 'A' | 'B'
  haveAUsd: number
  haveBUsd: number
  shareA: number
}): number {
  const { deposit, haveAUsd, haveBUsd, shareA } = p
  let max: number
  if (deposit === 'A') max = haveAUsd
  else if (deposit === 'B') max = haveBUsd
  else if (shareA <= 0) max = haveBUsd
  else if (shareA >= 1) max = haveAUsd
  else max = Math.min(haveAUsd / shareA, haveBUsd / (1 - shareA))
  return Math.max(0, Math.floor(max * 0.99 * 100) / 100)
}

/** Whole-token amounts (raw / 10^decimals) of `mints` in the wallet; SOL counts native SOL above the reserve. */
export async function walletAmounts(
  owner: string,
  mints: string[],
  f: FetchFn = fetch,
): Promise<Record<string, number>> {
  const [sol, ...perMint] = await Promise.all([
    rpc<{ value: number }>('getBalance', [owner, { commitment: 'confirmed' }], f),
    ...mints.map((mint) =>
      rpc<TokenAccounts>(
        'getTokenAccountsByOwner',
        [owner, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
        f,
      ),
    ),
  ])
  const out: Record<string, number> = {}
  mints.forEach((mint, i) => {
    const accs = (perMint[i] as TokenAccounts).value
    let ui = 0
    for (const a of accs) {
      const t = a.account.data.parsed.info.tokenAmount
      ui += Number(t.amount) / 10 ** (t.decimals ?? 0)
    }
    if (mint === WSOL_MINT) {
      const free = BigInt((sol as { value: number }).value) - SOL_RESERVE_LAMPORTS
      if (free > 0n) ui += Number(free) / 1e9
    }
    out[mint] = ui
  })
  return out
}
