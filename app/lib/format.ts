export function usd(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  const sign = n < 0 && Math.abs(n) >= 0.5 * 10 ** -digits ? '−' : ''
  const a = Math.abs(n)
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(2)}M`
  if (a >= 10_000) return `${sign}$${Math.round(a).toLocaleString('en-US')}`
  return `${sign}$${a.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

export function pct(n: number | null | undefined, digits = 1, sign = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  return `${sign && n > 0 ? '+' : ''}${n.toFixed(digits)} %`
}

export function price(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  if (n >= 1000) return Math.round(n).toLocaleString('en-US')
  if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return n.toPrecision(4)
}

export function amount(n: number, symbol: string): string {
  const v =
    n === 0 ? '0' : Math.abs(n) >= 1 ? n.toLocaleString('en-US', { maximumFractionDigits: 4 }) : n.toPrecision(4)
  return `${v} ${symbol}`
}

export function short(addr: string): string {
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`
}

export function days(n: number): string {
  if (!Number.isFinite(n)) return '—'
  if (n < 1) return `${Math.max(1, Math.round(n * 24))} h`
  return `${n.toFixed(n < 10 ? 1 : 0)} days`
}

/** UI amount → raw integer string (floor). */
export function rawFromUi(ui: number, decimals: number): string {
  if (!(ui > 0) || !Number.isFinite(ui)) return '0'
  return BigInt(Math.floor(ui * 10 ** decimals)).toString()
}
