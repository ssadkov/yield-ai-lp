import { RefreshControl, ScrollView, Text } from 'react-native'
import { router } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import {
  Button,
  BigNumber,
  Card,
  Label,
  CoinGeckoAttribution,
  Empty,
  ErrorBox,
  Loading,
  Sources,
} from '@/components/ui'
import { s } from '@/constants/theme'
import { api } from '@/lib/api'
import { usd } from '@/lib/format'
import { PositionCard } from '@/components/position-card'

export default function Positions() {
  const wallet = useSeekerWallet()
  const owner = wallet.account?.address
  const q = useQuery({
    queryKey: ['positions', owner],
    queryFn: () => api.positions(owner!),
    enabled: !!owner,
    refetchInterval: 60_000,
  })

  const featured = useQuery({
    queryKey: ['featured'],
    queryFn: () => api.featured(),
    enabled: !!q.data?.positions.length,
    staleTime: 60_000,
  })
  const logos = new Map<string, string | null | undefined>()
  for (const p of featured.data?.pools ?? []) {
    if (p.baseMint) logos.set(p.baseMint, p.baseImageUrl)
    if (p.quoteMint) logos.set(p.quoteMint, p.quoteImageUrl)
  }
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
        <Card>
          <Text style={s.h1}>Plan your first position</Text>
          <Text style={s.text}>
            Compare daily fees and price risk before you deposit. You can start with only USDC and keep SOL for costs.
          </Text>
          <Button title="Compare pools" onPress={() => router.dismissTo('/')} />
          <Button title="Ask AI advisor" kind="secondary" onPress={() => router.push('/assistant')} />
        </Card>
      ) : null}
      {q.data?.positions.length ? (
        <>
          <Label>Portfolio value · includes fees</Label>
          <BigNumber
            size={40}
            value={usd(
              q.data.positions.every((p) => p.valueUsd != null && p.fees.valueUsd != null) ? q.data.totalUsd : null,
            )}
          />
        </>
      ) : null}
      {q.data?.positions.map((p) => (
        <PositionCard key={p.positionMint} p={p} logos={logos} />
      ))}
      {q.data && q.data.positions.length > 0 ? (
        <>
          <Sources sources={q.data.sources} asOf={q.data.asOf} />
          <CoinGeckoAttribution attribution={q.data.attribution} />
        </>
      ) : null}
    </ScrollView>
  )
}
