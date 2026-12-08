/** Turn a JSON-RPC sendTransaction error into a sentence a user can act on. */
export interface RpcErrorBody {
  message?: string
  data?: { err?: unknown; logs?: string[] | null }
}

// Orca Whirlpool: token amount outside the min/max set from the slippage tolerance.
const WHIRLPOOL_SLIPPAGE = new Set([6017, 6018]) // TokenMaxExceeded, TokenMinSubceeded

function customCode(err: unknown): number | undefined {
  const ie = (err as { InstructionError?: [number, unknown] } | undefined)?.InstructionError
  const c = (ie?.[1] as { Custom?: number } | undefined)?.Custom
  return typeof c === 'number' ? c : undefined
}

export function explainRpcError(e: RpcErrorBody, fallback = 'request failed'): string {
  const logs = e.data?.logs ?? []
  const code = customCode(e.data?.err)
  const whirlpoolFailed = logs.some((l) => /^Program whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc failed/.test(l))
  if (code !== undefined && WHIRLPOOL_SLIPPAGE.has(code) && whirlpoolFailed)
    return 'The price moved more than the allowed slippage while you were signing. Nothing changed; prepare it again.'
  if (logs.some((l) => /insufficient funds/i.test(l)))
    return 'Your wallet does not hold enough tokens for this amount. Nothing changed.'
  const base = e.message ?? fallback
  return code !== undefined ? `${base} (program error ${code})` : base
}
