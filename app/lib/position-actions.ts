import { router } from 'expo-router'
import { api } from '@/lib/api'
import { amount, usd } from '@/lib/format'
import { setIntent } from '@/lib/intent'
import type { PositionView } from '@/lib/types'

export const REBALANCE_WIDTHS = [0, 5, 10, 15, 20]

export function startAction(p: PositionView, action: 'claim' | 'close') {
  setIntent({
    action,
    title: action === 'claim' ? `Claim fees from ${p.label}` : `Close ${p.label}`,
    pool: p.pool,
    tokenMints: [p.tokenA.mint, p.tokenB.mint],
    positionMints: [p.positionMint],
    tokens: [p.tokenA, p.tokenB],
    needsDeviceKey: false,
    notes:
      action === 'close'
        ? [
            `You withdraw about ${amount(p.tokenA.amount, p.tokenA.symbol)} + ${amount(p.tokenB.amount, p.tokenB.symbol)} plus fees.`,
          ]
        : [
            `Unclaimed: ${amount(p.fees.feeA, p.tokenA.symbol)} + ${amount(p.fees.feeB, p.tokenB.symbol)} (${usd(p.fees.valueUsd)}).`,
          ],
    build: (owner) =>
      action === 'claim'
        ? api.txClaim({ owner, positionMint: p.positionMint })
        : api.txClose({ owner, positionMint: p.positionMint, slippageBps: EXIT_SLIPPAGE_BPS }),
  })
  router.push('/review')
}

/**
 * Close and rebalance run when the price is often near a range edge, where the smaller token's
 * amount swings tens of percent per 0.5 % of price; 0.5 % failed on the phone (2026-12-08, Orca
 * TokenMinSubceeded). 1 % still caps the loss to price moves while signing.
 */
export const EXIT_SLIPPAGE_BPS = 100

/** widthPct 0 = keep the current width, re-centred on the current price; the server snaps ticks. */
export function startRebalance(p: PositionView, widthPct: number) {
  setIntent({
    action: 'rebalance',
    title: `Rebalance ${p.label}${widthPct ? ` to ±${widthPct} %` : ' (same width, re-centred)'}`,
    pool: p.pool,
    tokenMints: [p.tokenA.mint, p.tokenB.mint],
    positionMints: [p.positionMint],
    tokens: [p.tokenA, p.tokenB],
    needsDeviceKey: true,
    notes: [
      'Closes the old range (collecting fees), swaps to the new ratio if needed, and opens a new range around the current price.',
      'If the price moves more than 1 % while you sign, the network rejects it and nothing changes.',
      `Below the new range the position becomes 100 % ${p.tokenA.symbol}; above it 100 % ${p.tokenB.symbol}.`,
    ],
    build: (owner, key) =>
      api.txRebalance({
        owner,
        positionMint: p.positionMint,
        newPositionMint: key!.address,
        slippageBps: EXIT_SLIPPAGE_BPS,
        ...(widthPct ? { widthPct } : {}),
      }),
  })
  router.push('/review')
}
