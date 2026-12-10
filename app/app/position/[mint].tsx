import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import {
  BigNumber,
  Button,
  Card,
  Chip,
  CoinGeckoAttribution,
  Empty,
  ErrorBox,
  KV,
  Label,
  Loading,
  Pill,
  Spoiler,
  TokenPair,
} from '@/components/ui'
import { colors, F, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { amount, pct, price, usd } from '@/lib/format'
import { REBALANCE_WIDTHS, startAction, startRebalance } from '@/lib/position-actions'
import { RangeBar, statusText } from '@/components/position-ui'

export default function PositionDetail() {
  const { mint, action } = useLocalSearchParams<{ mint: string; action?: string }>()
  const wallet = useSeekerWallet()
  const owner = wallet.account?.address
  const [sheet, setSheet] = useState(action === 'rebalance')
  const [width, setWidth] = useState(0)
  const q = useQuery({ queryKey: ['positions', owner], queryFn: () => api.positions(owner!), enabled: !!owner })
  const featured = useQuery({ queryKey: ['featured'], queryFn: () => api.featured(), staleTime: 60_000 })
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

  const f = featured.data?.pools.find((x) => x.address === p.pool)
  const out = p.status !== 'in-range'
  const tone = out ? 'danger' : p.edge.nearEdge ? 'warn' : 'gain'
  const feesUsd = p.fees.valueUsd ?? 0
  const canClaim = p.fees.feeA > 0 || p.fees.feeB > 0
  const [dollars, cents] = usd(p.valueUsd).split('.')

  return (
    <SafeAreaView style={s.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 140 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <TokenPair
            a={{ uri: f?.baseImageUrl, symbol: p.tokenA.symbol }}
            b={{ uri: f?.quoteImageUrl, symbol: p.tokenB.symbol }}
            size={44}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.h2} numberOfLines={1}>
              {p.tokenA.symbol} / {p.tokenB.symbol}
            </Text>
            <Text style={s.small}>Orca Whirlpool</Text>
          </View>
          <Pill text={statusText(p)} tone={tone} />
        </View>

        <View style={{ gap: 4 }}>
          <Label>Position value</Label>
          <BigNumber value={dollars} tail={cents ? `.${cents}` : ''} size={56} />
          <Text style={[s.text, { color: colors.gain, fontFamily: F[600] }]}>
            +{usd(feesUsd)} in fees, not claimed yet{p.fees.live ? '' : ' (last stored)'}
          </Text>
        </View>

        {out ? (
          <View style={[s.card, { backgroundColor: colors.dangerSoft, borderColor: colors.dangerSoft }]}>
            <Text style={[s.h2, { color: colors.danger }]}>Not earning right now</Text>
            <Text style={s.text}>{p.riskLine}</Text>
            {!sheet ? <Button title="Rebalance around today's price" onPress={() => setSheet(true)} /> : null}
          </View>
        ) : null}

        <Card>
          <View style={s.row}>
            <Text style={s.h2}>Your range</Text>
            <Text style={s.muted}>now {price(p.price)}</Text>
          </View>
          <RangeBar p={p} />
          {!out ? <Text style={s.small}>{p.riskLine}</Text> : null}
        </Card>

        {sheet ? (
          <Card style={{ borderColor: colors.accent, borderWidth: 2 }}>
            <Text style={s.h2}>Rebalance around {price(p.price)}</Text>
            <Label>New range width</Label>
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
              Closes this position (collecting its fees), swaps to the right mix and opens a new one. 10 % of collected
              fees go to Yield AI when the fee is active. Swap and network fees apply.
            </Text>
            <Button title="Review rebalance" onPress={() => startRebalance(p, width)} />
            <Button title="Cancel" kind="ghost" size="medium" onPress={() => setSheet(false)} />
          </Card>
        ) : null}

        {ins.data ? (
          <Card>
            <Text style={s.h2}>Why did it move?</Text>
            <Text style={s.text}>{ins.data.moved.text ?? 'No CoinGecko price change available.'}</Text>
            {ins.data.health ? (
              <Spoiler title="Last 24 hours">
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
              </Spoiler>
            ) : null}
            <CoinGeckoAttribution attribution={ins.data.attribution} />
          </Card>
        ) : null}

        <View style={s.card}>
          <Spoiler title="Position details">
            <KV k={p.tokenA.symbol} v={amount(p.tokenA.amount, p.tokenA.symbol)} hint={usd(p.tokenA.valueUsd)} />
            <KV k={p.tokenB.symbol} v={amount(p.tokenB.amount, p.tokenB.symbol)} hint={usd(p.tokenB.valueUsd)} />
            <KV
              k="Unclaimed fees"
              v={usd(p.fees.valueUsd)}
              hint={`${amount(p.fees.feeA, p.tokenA.symbol)} + ${amount(p.fees.feeB, p.tokenB.symbol)}`}
            />
            <KV k="Range" v={`${price(p.lowerPrice)} – ${price(p.upperPrice)} ${p.tokenB.symbol}`} />
            <KV k="Distance to edges" v={`${pct(p.edge.toLowerPct, 1, true)} / ${pct(p.edge.toUpperPct, 1, true)}`} />
            <KV k="Position NFT" v={`${p.positionMint.slice(0, 4)}…${p.positionMint.slice(-4)}`} />
            <CoinGeckoAttribution attribution={q.data?.attribution} />
          </Spoiler>
        </View>

        <Button
          title="✦ Ask AI about this position"
          kind="secondary"
          onPress={() => router.push({ pathname: '/assistant', params: { position: p.positionMint } })}
        />
        <Button title="Close position" kind="danger" size="medium" onPress={() => startAction(p, 'close')} />
      </ScrollView>

      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          padding: 20,
          paddingBottom: 28,
          backgroundColor: colors.bg,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          flexDirection: 'row',
          gap: 10,
        }}
      >
        <Button
          flex
          title={canClaim ? `Claim ${usd(feesUsd)}` : 'No fees yet'}
          disabled={!canClaim}
          onPress={() => startAction(p, 'claim')}
        />
        {!out && !sheet ? <Button flex kind="secondary" title="Rebalance" onPress={() => setSheet(true)} /> : null}
      </View>
    </SafeAreaView>
  )
}
