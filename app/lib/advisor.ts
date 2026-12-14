/**
 * Yield advisor: deterministic suggestions from the wallet and its positions. The numbers come from
 * here, never from the language model; the AI assistant only explains a suggestion when asked.
 */
import type { FeaturedRow, PositionView } from '@/lib/types'

export interface Holding {
  mint: string
  symbol: string
  amount: number
  usd: number
}

export interface Suggestion {
  id: string
  tone: 'danger' | 'warn' | 'accent'
  title: string
  body: string
  cta: { label: string; href: string }
  /** Question for the AI assistant, prefilled when the user taps "Ask AI". */
  ask: string
}

/** Below this a suggestion is not worth a transaction (fees, rent). */
export const MIN_USD = 5

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

export function perDay(usd: number, aprPct: number | null): number | null {
  if (aprPct === null || !Number.isFinite(aprPct)) return null
  return (usd * aprPct) / 100 / 365
}

function money(n: number): string {
  if (n >= 100) return `$${Math.round(n).toLocaleString('en-US')}`
  return `$${n.toFixed(2)}`
}

/** Wallet tokens priced with the featured pools' CoinGecko prices. */
export function holdingsFrom(amounts: Record<string, number>, featured: FeaturedRow[]): Holding[] {
  const known = new Map<string, { symbol: string; price: number | null }>()
  for (const p of featured) {
    if (p.baseMint) known.set(p.baseMint, { symbol: p.baseSymbol ?? '?', price: p.basePriceUsd ?? null })
    if (p.quoteMint) known.set(p.quoteMint, { symbol: p.quoteSymbol ?? '?', price: p.quotePriceUsd ?? null })
  }
  const out: Holding[] = []
  for (const [mint, amount] of Object.entries(amounts)) {
    const k = known.get(mint)
    if (!k || k.price === null || amount <= 0) continue
    out.push({ mint, symbol: k.symbol, amount, usd: amount * k.price })
  }
  return out.sort((a, b) => b.usd - a.usd)
}

export function advise(input: {
  positions: PositionView[]
  holdings: Holding[]
  featured: FeaturedRow[]
}): Suggestion[] {
  const { positions, holdings, featured } = input
  const out: Suggestion[] = []

  for (const p of positions) {
    const href = `/position/${p.positionMint}?action=rebalance`
    if (p.status !== 'in-range') {
      out.push({
        id: `out:${p.positionMint}`,
        tone: 'danger',
        title: `${p.label} left its range`,
        body: 'It earns no fees until the price comes back. You can wait or review a new range.',
        cta: { label: 'Rebalance', href },
        ask: `My ${p.label} position is out of range. Should I rebalance now or wait?`,
      })
    } else if (p.edge.nearEdge) {
      const to = Math.min(Math.abs(p.edge.toLowerPct), Math.abs(p.edge.toUpperPct))
      out.push({
        id: `edge:${p.positionMint}`,
        tone: 'warn',
        title: `${p.label} is close to the edge`,
        body: `The price is ${to.toFixed(1)} % from the end of your range. Compare the cost of rebalancing with waiting.`,
        cta: { label: 'Rebalance', href },
        ask: `My ${p.label} position is near the edge of its range. Should I rebalance?`,
      })
    }
  }

  const byBase = new Map(
    featured.filter((f) => f.baseMint && f.guard.verdict !== 'blocked').map((f) => [f.baseMint!, f]),
  )
  // A volatile token the user already holds: earn on it in its own pool.
  const held = holdings.find((h) => h.usd >= MIN_USD && byBase.has(h.mint))
  if (held) {
    const pool = byBase.get(held.mint)!
    const day = perDay(held.usd, pool.feeAprPct)
    out.push({
      id: `hold:${held.mint}`,
      tone: 'accent',
      title: `Put your ${held.symbol} to work`,
      body:
        `You hold ${money(held.usd)} of ${held.symbol}. Estimated gross fees in ${pool.name}` +
        (day !== null ? `: about ${money(day)} a day at today's rate.` : '.') +
        ` Single-token entry swaps part into ${pool.quoteSymbol ?? 'USDC'}.`,
      cta: { label: `Earn on ${held.symbol}`, href: `/plan/${pool.address}` },
      ask: `I hold ${held.amount.toPrecision(4)} ${held.symbol}. Is ${pool.name} a good place for it, and what range would you use?`,
    })
  }

  // Idle dollars: the featured pool with the best fee rate today.
  const usdc = holdings.find((h) => h.mint === USDC_MINT)
  if (usdc && usdc.usd >= MIN_USD) {
    const best = [...featured]
      .filter((f) => f.quoteMint === USDC_MINT && f.feeAprPct !== null && f.guard.verdict !== 'blocked')
      .sort((a, b) => (b.feeAprPct ?? 0) - (a.feeAprPct ?? 0))[0]
    if (best) {
      const day = perDay(usdc.usd, best.feeAprPct)
      out.push({
        id: 'idle-usdc',
        tone: 'accent',
        title: `${money(usdc.usd)} USDC is sitting idle`,
        body:
          `${best.name} has the highest estimated fee APR of these pools` +
          (day !== null ? `: about ${money(day)} a day for your USDC.` : '.') +
          ` Part becomes ${best.baseSymbol ?? 'the other token'}, so its price moves your balance.`,
        cta: { label: `Earn with ${best.baseSymbol ?? 'it'}`, href: `/plan/${best.address}` },
        ask: `I have ${money(usdc.usd)} USDC idle. Which pool would you use and why?`,
      })
    }
  }

  return out.slice(0, 3)
}
