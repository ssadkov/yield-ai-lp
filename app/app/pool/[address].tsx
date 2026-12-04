import { ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Checks, CoinGeckoAttribution, ErrorBox, KV, Loading, Sources, Verdict } from '@/components/ui'
import { PriceChart } from '@/components/price-chart'
import { colors, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { pct, price, usd } from '@/lib/format'

export default function PoolScreen() {
  const { address } = useLocalSearchParams<{ address: string }>()
  const pool = useQuery({ queryKey: ['pool', address], queryFn: () => api.pool(address) })
  const candles = useQuery({
    queryKey: ['candles', address],
    queryFn: () => api.candles(address),
    enabled: !!pool.data,
  })

  if (pool.isLoading) return <Loading label="Reading the pool on-chain and from CoinGecko…" />
  if (pool.error || !pool.data)
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.scroll}>
        <ErrorBox error={pool.error} onRetry={() => pool.refetch()} />
      </ScrollView>
    )
  const { pool: p, market, guard, crossCheck } = pool.data
  const A = p.tokenA.symbol
  const B = p.tokenB.symbol

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll}>
      <Card>
        <Text style={s.h1}>
          {A} / {B}
        </Text>
        <KV k="Price (on-chain)" v={`${price(p.price)} ${B}`} hint={`per ${A}`} />
        <KV k="Fee tier (on-chain)" v={`${p.feeRatePct.toFixed(2)} %`} hint={`tick spacing ${p.tickSpacing}`} />
        {market ? (
          <>
            <KV k="Liquidity (TVL)" v={usd(market.tvlUsd)} />
            <KV
              k="Volume 24h"
              v={usd(market.volume24hUsd)}
              hint={
                market.volumeTrend6hVs24h !== null
                  ? `last 6 h pace: ${pct(market.volumeTrend6hVs24h * 100, 0)} of 24 h`
                  : undefined
              }
            />
            <KV
              k="Fee APR (whole pool)"
              v={pct(market.feeAprPct, 0)}
              hint="estimate: 24h volume × fee rate × 365 / TVL"
            />
            <KV
              k="Price change"
              v={`1h ${pct(market.priceChangePct.h1, 1, true)} · 24h ${pct(market.priceChangePct.h24, 1, true)}`}
            />
          </>
        ) : (
          <Text style={[s.text, { color: colors.warn }]}>
            CoinGecko market data unavailable: {pool.data.marketError?.message}. Planning needs it.
          </Text>
        )}
        {crossCheck?.apr24hPct ? <KV k="Orca API fee APR (cross-check)" v={pct(crossCheck.apr24hPct, 0)} /> : null}
        {pool.data.priceCheck?.text ? (
          <Text style={[s.small, { color: colors.warn }]} accessibilityRole="alert">
            {pool.data.priceCheck.text}
          </Text>
        ) : null}
        <CoinGeckoAttribution attribution={pool.data.attribution} />
      </Card>

      <Card>
        <Text style={s.h2}>Price, last 7 days</Text>
        {candles.isLoading ? <Loading label="Loading CoinGecko candles…" /> : null}
        {candles.error ? <ErrorBox error={candles.error} onRetry={() => candles.refetch()} /> : null}
        {candles.data ? (
          <PriceChart candles={candles.data.candles} entry={p.price} label={`${A} in ${B}, hourly`} />
        ) : null}
        <CoinGeckoAttribution />
      </Card>

      <Card>
        <Verdict verdict={guard.verdict} />
        <Checks checks={guard.checks} />
        {guard.tokens.map((t) => (
          <View key={t.mint} style={{ gap: 6, marginTop: 6 }}>
            <Text style={s.h2}>{t.symbol} safety</Text>
            <Checks checks={t.checks} />
          </View>
        ))}
      </Card>

      <Card>
        <Text style={s.text}>
          If the price falls below your range, your position becomes{' '}
          <Text style={{ fontWeight: '700' }}>100 % {A}</Text>. Above the range it becomes{' '}
          <Text style={{ fontWeight: '700' }}>100 % {B}</Text>. Outside the range it earns no fees.
        </Text>
      </Card>

      <Button
        title={guard.verdict === 'blocked' ? 'This pool cannot be planned' : 'Plan a range'}
        disabled={guard.verdict === 'blocked' || !market}
        onPress={() => router.push(`/plan/${address}`)}
      />
      <Sources sources={pool.data.sources} asOf={pool.data.asOf} />
    </ScrollView>
  )
}
