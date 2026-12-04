import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { CoinGeckoAttribution, Empty, ErrorBox, Loading, Sources } from '@/components/ui'
import { colors, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { pct, usd } from '@/lib/format'
import { RangeBar, statusColor, statusText } from '@/components/position-ui'

export default function Positions() {
  const wallet = useSeekerWallet()
  const owner = wallet.account?.address
  const q = useQuery({
    queryKey: ['positions', owner],
    queryFn: () => api.positions(owner!),
    enabled: !!owner,
    refetchInterval: 60_000,
  })

  if (!owner) return <Empty text="Connect your wallet on the home screen to see your positions." />
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={s.scroll}
      refreshControl={
        <RefreshControl
          refreshing={q.isRefetching}
          onRefresh={() => {
            void q.refetch()
          }}
        />
      }
    >
      {q.isLoading ? <Loading label="Reading your Orca positions on-chain…" /> : null}
      {q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : null}
      {q.data && q.data.positions.length === 0 ? (
        <Empty text="No Orca Whirlpool positions in this wallet yet. Plan one from a pool." />
      ) : null}
      {q.data ? <Text style={s.h2}>Total {usd(q.data.totalUsd)}</Text> : null}
      {q.data?.positions.map((p) => (
        <Pressable
          key={p.positionMint}
          accessibilityRole="button"
          accessibilityLabel={`${p.label}, ${statusText(p)}, value ${usd(p.valueUsd)}, unclaimed fees ${usd(p.fees.valueUsd)}`}
          onPress={() => router.push(`/position/${p.positionMint}`)}
          style={({ pressed }) => [s.card, { opacity: pressed ? 0.8 : 1 }]}
        >
          <View style={s.row}>
            <Text style={s.h2}>{p.label}</Text>
            <Text style={{ color: statusColor(p), fontWeight: '700' }}>{statusText(p)}</Text>
          </View>
          <RangeBar p={p} />
          <View style={s.row}>
            <Text style={s.muted}>Value {usd(p.valueUsd)}</Text>
            <Text style={s.muted}>Fees {usd(p.fees.valueUsd)}</Text>
            <Text style={s.muted}>
              to edge {pct(p.edge.nearestEdge === 'lower' ? p.edge.toLowerPct : p.edge.toUpperPct, 1, true)}
            </Text>
          </View>
          <Text style={s.small}>{p.riskLine}</Text>
        </Pressable>
      ))}
      {q.data ? (
        <>
          <Sources sources={q.data.sources} asOf={q.data.asOf} />
          <CoinGeckoAttribution attribution={q.data.attribution} />
        </>
      ) : null}
    </ScrollView>
  )
}
