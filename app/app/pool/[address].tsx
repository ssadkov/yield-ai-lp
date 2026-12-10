import { ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  BigNumber,
  Button,
  Card,
  Checks,
  CoinGeckoAttribution,
  ErrorBox,
  KV,
  Label,
  Loading,
  Pill,
  Sources,
  Spoiler,
  TokenPair,
  Verdict,
} from '@/components/ui'
import { PriceChart } from '@/components/price-chart'
import { colors, F, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { perDay } from '@/lib/advisor'
import { pct, price, usd } from '@/lib/format'

function Stat({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={s.small}>{k}</Text>
      <Text style={{ fontFamily: F[700], fontSize: 18, color: tone ?? colors.text }}>{v}</Text>
    </View>
  )
}

export default function PoolScreen() {
  const { address } = useLocalSearchParams<{ address: string }>()
  const pool = useQuery({ queryKey: ['pool', address], queryFn: () => api.pool(address) })
  const featured = useQuery({ queryKey: ['featured'], queryFn: () => api.featured(), staleTime: 60_000 })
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
  const f = featured.data?.pools.find((x) => x.address === address)
  const apr = market?.feeAprPct ?? null
  const day = perDay(1000, apr)
  const blocked = guard.verdict === 'blocked' || !market
  const change = market?.priceChangePct.h24 ?? null

  return (
    <SafeAreaView style={s.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 120 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <TokenPair a={{ uri: f?.baseImageUrl, symbol: A }} b={{ uri: f?.quoteImageUrl, symbol: B }} size={48} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={s.h1} numberOfLines={1} adjustsFontSizeToFit>
              {A} / {B}
            </Text>
            <Text style={s.small}>{f?.kind ? `${f.kind} · ` : ''}Orca Whirlpool</Text>
          </View>
          <Pill
            text={guard.verdict === 'ok' ? 'Checked' : guard.verdict === 'warn' ? 'Warnings' : 'Blocked'}
            tone={guard.verdict === 'ok' ? 'gain' : guard.verdict === 'warn' ? 'warn' : 'danger'}
          />
        </View>

        <View style={{ gap: 2 }}>
          <Label>Earns in fees</Label>
          <BigNumber
            value={apr === null ? '—' : apr >= 10 ? apr.toFixed(0) : apr.toFixed(1)}
            tail=" % a year"
            size={56}
            color={colors.gain}
          />
          <Text style={s.muted}>Whole pool, last 24 h, at today&apos;s volume. Not a promise.</Text>
        </View>

        <View style={[s.card, { flexDirection: 'row' }]}>
          <Stat k="$1,000 earns" v={day === null ? '—' : `${usd(day)}/day`} tone={colors.gain} />
          <Stat k="Liquidity" v={usd(market?.tvlUsd ?? null)} />
          <Stat
            k="Price 24 h"
            v={pct(change, 1, true)}
            tone={change === null ? undefined : change >= 0 ? colors.gain : colors.danger}
          />
        </View>

        <Card>
          <Text style={s.h2}>How it works</Text>
          <Text style={s.text}>
            You add {A} and {B} in a price range. While the price stays inside it, you earn a share of every trade.
            Below the range you end up holding only {A}, above it only {B}, and it stops earning until you rebalance.
          </Text>
        </Card>

        <Card>
          <View style={s.row}>
            <Text style={s.h2}>Price, 7 days</Text>
            <Text style={s.muted}>
              {price(p.price)} {B}
            </Text>
          </View>
          {candles.isLoading ? <Loading label="Loading CoinGecko candles…" /> : null}
          {candles.error ? <ErrorBox error={candles.error} onRetry={() => candles.refetch()} /> : null}
          {candles.data ? (
            <PriceChart candles={candles.data.candles} entry={p.price} label={`${A} in ${B}, hourly`} />
          ) : null}
          <CoinGeckoAttribution />
        </Card>

        <View style={s.card}>
          <Spoiler title="Safety checks">
            <Verdict verdict={guard.verdict} />
            <Checks checks={guard.checks} />
            {guard.tokens.map((t) => (
              <View key={t.mint} style={{ gap: 6, marginTop: 6 }}>
                <Text style={s.h2}>{t.symbol}</Text>
                <Checks checks={t.checks} />
              </View>
            ))}
          </Spoiler>
        </View>

        <View style={s.card}>
          <Spoiler title="Pool details">
            <KV k="Price (on-chain)" v={`${price(p.price)} ${B}`} hint={`per ${A}`} />
            <KV k="Fee tier" v={`${p.feeRatePct.toFixed(2)} %`} hint={`tick spacing ${p.tickSpacing}`} />
            {market ? (
              <>
                <KV
                  k="Volume 24 h"
                  v={usd(market.volume24hUsd)}
                  hint={
                    market.volumeTrend6hVs24h !== null
                      ? `last 6 h pace: ${pct(market.volumeTrend6hVs24h * 100, 0)} of 24 h`
                      : undefined
                  }
                />
                <KV k="Fee APR formula" v={pct(market.feeAprPct, 1)} hint="24 h volume × fee rate × 365 ÷ TVL" />
                <KV k="Price change 1 h" v={pct(market.priceChangePct.h1, 1, true)} />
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
            <Sources sources={pool.data.sources} asOf={pool.data.asOf} />
            <CoinGeckoAttribution attribution={pool.data.attribution} />
          </Spoiler>
        </View>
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
        }}
      >
        <Button
          title={blocked ? 'This pool cannot be used' : 'Start earning'}
          disabled={blocked}
          onPress={() => router.push(`/plan/${address}`)}
        />
      </View>
    </SafeAreaView>
  )
}
