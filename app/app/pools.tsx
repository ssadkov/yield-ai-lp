import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Card, Chip, CoinGeckoAttribution, Empty, ErrorBox, Loading, Pill, Sources, TokenPair } from '@/components/ui'
import { colors, F, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { feeRate } from '@/lib/opportunities'
import { pct, usd } from '@/lib/format'
import type { FinderRow } from '@/lib/types'

function PoolRow({ p }: { p: FinderRow }) {
  const tone = p.guard.verdict === 'ok' ? 'gain' : p.guard.verdict === 'warn' ? 'warn' : 'danger'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${p.name}, fee APR ${pct(p.feeAprPct, 0)}, TVL ${usd(p.tvlUsd)}, pool guard ${p.guard.verdict}`}
      onPress={() => router.push(`/pool/${p.address}`)}
      style={({ pressed }) => [
        s.card,
        {
          opacity: pressed ? 0.85 : 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          padding: 13,
          backgroundColor: colors.bg,
        },
      ]}
    >
      <TokenPair
        a={{ uri: p.baseImageUrl, symbol: p.baseSymbol }}
        b={{ uri: p.quoteImageUrl, symbol: p.quoteSymbol }}
        size={36}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.h2, { fontSize: 16 }]} adjustsFontSizeToFit numberOfLines={1}>
          {p.name}
        </Text>
        <Text style={s.small}>
          TVL {usd(p.tvlUsd)}
          {'\n'}24h volume {usd(p.volume24hUsd)}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={{ fontFamily: F[800], fontSize: 20, color: tone === 'danger' ? colors.muted : colors.gain }}>
          {feeRate(p.feeAprPct)}
        </Text>
        <Text style={s.small}>Fee APR</Text>
        {p.guard.verdict !== 'ok' ? <Pill text={p.guard.verdict === 'warn' ? 'Check' : 'Blocked'} tone={tone} /> : null}
      </View>
    </Pressable>
  )
}

export default function Pools() {
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [tab, setTab] = useState<'top' | 'trending'>('top')
  const [sort, setSort] = useState<'volume' | 'tvl' | 'feeApr'>('volume')

  const finder = useQuery({
    queryKey: ['pools', tab, submitted, sort],
    queryFn: () => (tab === 'trending' && !submitted ? api.trending() : api.findPools(submitted || undefined, sort)),
  })

  function reset(next: 'top' | 'trending') {
    setTab(next)
    setSubmitted('')
    setQuery('')
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
      <TextInput
        style={s.input}
        placeholder="Search SOL, SPYx or a token mint"
        placeholderTextColor={colors.muted}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={() => setSubmitted(query.trim())}
        accessibilityLabel="Search pools by token"
      />
      <View style={s.rowWrap}>
        <Chip label="Top" selected={tab === 'top' && !submitted} onPress={() => reset('top')} />
        <Chip label="Trending" selected={tab === 'trending' && !submitted} onPress={() => reset('trending')} />
        {submitted ? <Chip label={`“${submitted}” ✕`} selected onPress={() => reset(tab)} /> : null}
      </View>
      {tab === 'top' || submitted ? (
        <View style={s.rowWrap}>
          <Chip label="Volume" selected={sort === 'volume'} onPress={() => setSort('volume')} />
          <Chip label="TVL" selected={sort === 'tvl'} onPress={() => setSort('tvl')} />
          <Chip label="Fee APR" selected={sort === 'feeApr'} onPress={() => setSort('feeApr')} />
        </View>
      ) : null}

      {finder.data && finder.data.pools.length ? (
        <Text style={s.small}>
          Pool fees annualized from 24h volume. Open a pair to check risk and simulate a deposit.
        </Text>
      ) : null}
      {finder.isLoading ? <Loading label="Asking CoinGecko for pools…" /> : null}
      {finder.error ? <ErrorBox error={finder.error} onRetry={() => finder.refetch()} /> : null}
      {finder.data && finder.data.pools.length === 0 ? (
        <Empty text="No Orca pools found for that token on CoinGecko." />
      ) : null}
      {finder.data?.pools.map((p) => (
        <PoolRow key={p.address} p={p} />
      ))}
      <Card>
        <Text style={s.small}>Fee APR = 24 h volume × fee rate × 365 ÷ TVL, an estimate for the whole pool.</Text>
        {finder.data ? <Sources sources={finder.data.sources} asOf={finder.data.asOf} /> : null}
        <CoinGeckoAttribution attribution={finder.data?.attribution} />
      </Card>
    </ScrollView>
  )
}
