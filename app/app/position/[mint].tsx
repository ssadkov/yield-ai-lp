import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, Card, Chip, CoinGeckoAttribution, Empty, ErrorBox, KV, Loading } from '@/components/ui'
import { colors, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { amount, pct, price, usd } from '@/lib/format'
import { setIntent } from '@/lib/intent'
import { RangeBar, statusColor, statusText } from '@/components/position-ui'
import type { PositionView } from '@/lib/types'

const REBALANCE_WIDTHS = [0, 5, 10, 15, 20]

function startAction(p: PositionView, action: 'claim' | 'close') {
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
const EXIT_SLIPPAGE_BPS = 100

/** widthPct 0 = keep the current width, re-centred on the current price; the server snaps ticks. */
function startRebalance(p: PositionView, widthPct: number) {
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

export default function PositionDetail() {
  const { mint, action } = useLocalSearchParams<{ mint: string; action?: string }>()
  const wallet = useSeekerWallet()
  const owner = wallet.account?.address
  const [sheet, setSheet] = useState(action === 'rebalance')
  const [width, setWidth] = useState(0)
  const q = useQuery({ queryKey: ['positions', owner], queryFn: () => api.positions(owner!), enabled: !!owner })
  const p = q.data?.positions.find((x) => x.positionMint === mint)
  const ins = useQuery({
    queryKey: ['insight', owner, mint],
    queryFn: () => api.insight(owner!, mint),
    enabled: !!owner && !!p,
    staleTime: 60_000,
  })

  if (!owner) return <Empty text="Connect your wallet on the home screen to manage this position." />
  if (q.isLoading) return <Loading label="Reading the position on-chain…" />
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  if (!p) return <Empty text="This position is not in the connected wallet." />

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll}>
      <Card>
        <View style={s.row}>
          <Text style={s.h1}>{p.label}</Text>
          <Text style={{ color: statusColor(p), fontWeight: '700' }}>{statusText(p)}</Text>
        </View>
        <RangeBar p={p} />
        <Text style={s.text}>{p.riskLine}</Text>
        <KV k="Value" v={usd(p.valueUsd)} hint="CoinGecko prices" />
        <KV k={p.tokenA.symbol} v={amount(p.tokenA.amount, p.tokenA.symbol)} hint={usd(p.tokenA.valueUsd)} />
        <KV k={p.tokenB.symbol} v={amount(p.tokenB.amount, p.tokenB.symbol)} hint={usd(p.tokenB.valueUsd)} />
        <KV
          k="Unclaimed fees"
          v={usd(p.fees.valueUsd)}
          hint={`${amount(p.fees.feeA, p.tokenA.symbol)} + ${amount(p.fees.feeB, p.tokenB.symbol)}${p.fees.live ? '' : ' (last stored)'}`}
        />
        <KV k="Distance to edges" v={`${pct(p.edge.toLowerPct, 1, true)} / ${pct(p.edge.toUpperPct, 1, true)}`} />
        <KV k="Range" v={`${price(p.lowerPrice)} – ${price(p.upperPrice)} ${p.tokenB.symbol}`} />
        <CoinGeckoAttribution attribution={q.data?.attribution} />
      </Card>

      {ins.data ? (
        <Card>
          <Text style={s.h2}>Why did it move?</Text>
          <Text style={s.text}>{ins.data.moved.text ?? 'No CoinGecko price change available.'}</Text>
          {ins.data.health ? (
            <>
              <Text style={s.h2}>Last 24 hours</Text>
              <KV
                k="In range"
                v={`${ins.data.health.inRangeHours}/${ins.data.health.hours} h`}
                hint={pct(ins.data.health.inRangeShare * 100, 0)}
              />
              <KV
                k="Fees earned (estimate)"
                v={usd(ins.data.health.feesEst24hUsd)}
                hint={`vs ${usd(ins.data.health.projection24hUsd)} if always in range`}
              />
              <Text style={s.small}>{ins.data.health.method}</Text>
            </>
          ) : null}
          <CoinGeckoAttribution attribution={ins.data.attribution} />
        </Card>
      ) : null}

      <View style={{ gap: 8 }}>
        <Button
          title="Claim fees"
          onPress={() => startAction(p, 'claim')}
          disabled={!(p.fees.feeA > 0 || p.fees.feeB > 0)}
        />
        <Button title={sheet ? 'Hide rebalance' : 'Rebalance'} kind="secondary" onPress={() => setSheet(!sheet)} />
        <Button title="Close position" kind="danger" onPress={() => startAction(p, 'close')} />
        <Button
          title="Ask the AI assistant about it"
          kind="secondary"
          onPress={() => router.push({ pathname: '/assistant', params: { position: p.positionMint } })}
        />
      </View>

      {sheet ? (
        <Card style={{ borderColor: colors.accent }}>
          <Text style={s.h2}>Rebalance around {price(p.price)}</Text>
          <Text style={s.muted}>New range width:</Text>
          <View style={s.rowWrap}>
            {REBALANCE_WIDTHS.map((w) => (
              <Chip
                key={w}
                label={w === 0 ? 'Same width' : `±${w} %`}
                selected={width === w}
                onPress={() => setWidth(w)}
              />
            ))}
          </View>
          <Text style={s.small}>
            Closing collects your fees (10 % of collected fees go to Yield AI when the fee is active). Swap fees and
            network fees apply.
          </Text>
          <Button title="Review rebalance" onPress={() => startRebalance(p, width)} />
        </Card>
      ) : null}
    </ScrollView>
  )
}
