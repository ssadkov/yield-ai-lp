import { useMemo, useState } from 'react'
import { Modal, RefreshControl, Pressable, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { Image } from 'expo-image'
import LOGO from '../assets/yield/logo.png'
import { useQuery } from '@tanstack/react-query'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import {
  BigNumber,
  Button,
  CoinGeckoAttribution,
  ErrorBox,
  Label,
  Loading,
  Pill,
  Spoiler,
  TokenPair,
} from '@/components/ui'
import { PositionCard } from '@/components/position-card'
import { colors, F, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { advise, holdingsFrom, perDay, type Suggestion } from '@/lib/advisor'
import { walletAmounts } from '@/lib/balances'
import { PriceRisk } from '@/components/price-risk'
import { feeRate, feeText } from '@/lib/opportunities'
import { short, usd } from '@/lib/format'
import type { FeaturedRow } from '@/lib/types'

function FeaturedCard({ p, budget }: { p: FeaturedRow; budget: number }) {
  const day = perDay(budget, p.feeAprPct)
  const blocked = p.guard.verdict === 'blocked'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="See price chart, safety checks and plan a deposit"
      onPress={() =>
        router.push({ pathname: '/pool/[address]', params: { address: p.address, budget: String(budget) } })
      }
      style={({ pressed }) => [
        s.row,
        {
          backgroundColor: pressed ? colors.accentSoft : colors.bg,
          paddingVertical: 13,
          paddingHorizontal: 12,
          gap: 10,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.border,
        },
      ]}
    >
      <TokenPair
        a={{ uri: p.baseImageUrl, symbol: p.baseSymbol }}
        b={{ uri: p.quoteImageUrl, symbol: p.quoteSymbol }}
        size={33}
      />
      <View style={{ flex: 1, gap: 5, alignItems: 'flex-start' }}>
        <Text style={[s.h2, { fontSize: 16 }]} numberOfLines={1} adjustsFontSizeToFit>
          {p.baseSymbol} / {p.quoteSymbol}
        </Text>
        {blocked ? <Pill text="Blocked" tone="danger" /> : <PriceRisk address={p.address} />}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 3 }}>
        <Text
          style={{
            fontFamily: F[800],
            fontSize: 23,
            letterSpacing: -0.65,
            color: blocked ? colors.muted : colors.gain,
          }}
        >
          {feeRate(p.feeAprPct)}
        </Text>
        <Text style={s.small}>{blocked ? 'View risks' : day == null ? 'No estimate' : feeText(day) + ' / day'}</Text>
      </View>
    </Pressable>
  )
}
function AskAdvisor({ hasPositions, budget }: { hasPositions: boolean; budget: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open the AI advisor"
      onPress={() => router.push({ pathname: '/assistant', params: { budget: String(budget) } })}
      style={({ pressed }) => [
        s.row,
        { backgroundColor: colors.navy, borderRadius: 17, padding: 16, opacity: pressed ? 0.9 : 1 },
      ]}
    >
      <View style={{ gap: 4, flex: 1 }}>
        <Text style={{ color: '#FFFFFF', fontFamily: F[700], fontSize: 17 }}>Ask AI advisor</Text>
        <Text style={[s.small, { color: '#D7E8FF' }]}>
          {hasPositions ? 'Explain my fees and range' : 'Compare pools and risks'}
        </Text>
      </View>
      <Text
        style={{
          fontFamily: F[700],
          color: colors.navy,
          fontSize: 14,
          backgroundColor: '#FFFFFF',
          borderRadius: 12,
          paddingHorizontal: 14,
          paddingVertical: 10,
        }}
      >
        Open chat
      </Text>
    </Pressable>
  )
}

function SuggestionCard({ x }: { x: Suggestion }) {
  const tint = x.tone === 'danger' ? colors.danger : x.tone === 'warn' ? colors.warn : colors.accent
  const bg = x.tone === 'danger' ? colors.dangerSoft : x.tone === 'warn' ? colors.warnSoft : colors.accentSoft
  return (
    <View style={[s.card, { backgroundColor: bg, borderColor: bg, gap: 12 }]}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <Text style={{ color: tint, fontFamily: F[800], fontSize: 18 }}>✦</Text>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.h2}>{x.title}</Text>
          <Text style={s.text}>{x.body}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={x.cta.label} flex onPress={() => router.push(x.cta.href as never)} />
        <Button
          title="Ask AI"
          kind="ghost"
          onPress={() => router.push({ pathname: '/assistant', params: { prompt: x.ask } })}
        />
      </View>
    </View>
  )
}

export default function Home() {
  const wallet = useSeekerWallet()
  const owner = wallet.account?.address
  const [busy, setBusy] = useState(false)
  const [walletError, setWalletError] = useState<unknown>(null)

  const featured = useQuery({ queryKey: ['featured'], queryFn: () => api.featured(), staleTime: 60_000 })
  const pools = useMemo(() => featured.data?.pools ?? [], [featured.data])
  const mints = useMemo(
    () => Array.from(new Set(pools.flatMap((p) => [p.baseMint, p.quoteMint]).filter((m): m is string => !!m))),
    [pools],
  )
  const logos = useMemo(() => {
    const m = new Map<string, string | null | undefined>()
    for (const p of pools) {
      if (p.baseMint) m.set(p.baseMint, p.baseImageUrl)
      if (p.quoteMint) m.set(p.quoteMint, p.quoteImageUrl)
    }
    return m
  }, [pools])

  const positions = useQuery({
    queryKey: ['positions', owner],
    queryFn: () => api.positions(owner!),
    enabled: !!owner,
    refetchInterval: 60_000,
  })
  const amounts = useQuery({
    queryKey: ['wallet-amounts', owner, mints.join(',')],
    queryFn: () => walletAmounts(owner!, mints),
    enabled: !!owner && mints.length > 0,
    staleTime: 30_000,
  })
  const seeker = useQuery({
    queryKey: ['seeker', owner],
    queryFn: () => api.seeker(owner!),
    enabled: !!owner,
    staleTime: 10 * 60_000,
  })

  const suggestions = useMemo(
    () =>
      positions.data && amounts.data
        ? advise({ positions: positions.data.positions, holdings: holdingsFrom(amounts.data, pools), featured: pools })
        : [],
    [positions.data, amounts.data, pools],
  )

  async function connect(anyWallet = false) {
    setBusy(true)
    setWalletError(null)
    try {
      await wallet.connect({ anyWallet })
      setMenu(false)
    } catch (e) {
      setWalletError(e)
    } finally {
      setBusy(false)
    }
  }

  const [menu, setMenu] = useState(false)
  const [budget, setBudget] = useState(1000)
  const list = owner ? (positions.data?.positions ?? []) : []
  const total = list.every((p) => p.valueUsd !== null && p.fees.valueUsd !== null) ? positions.data?.totalUsd : null
  const unclaimed = list.every((p) => p.fees.valueUsd !== null) ? list.reduce((v, p) => v + p.fees.valueUsd!, 0) : null
  const refresh = () =>
    Promise.all([
      featured.refetch(),
      ...(owner ? [positions.refetch(), seeker.refetch(), ...(mints.length ? [amounts.refetch()] : [])] : []),
    ])
  const [pull, setPull] = useState(false)
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View
        style={[s.row, { paddingHorizontal: 18, paddingVertical: 9, borderBottomWidth: 1, borderColor: colors.border }]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }}>
          <Image
            source={LOGO}
            style={{ width: 34, height: 34 }}
            contentFit="contain"
            accessibilityIgnoresInvertColors
          />
          <Text style={{ fontFamily: F[800], color: colors.text, fontSize: 20, letterSpacing: -0.6 }}>Yield AI</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={owner ? 'Wallet ' + short(owner) : 'Connect wallet'}
          onPress={() => {
            setWalletError(null)
            setMenu(true)
          }}
          style={({ pressed }) => ({
            minHeight: 44,
            justifyContent: 'center',
            borderRadius: 14,
            paddingHorizontal: 13,
            backgroundColor: owner ? colors.accentSoft : colors.accent,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Text style={{ color: owner ? colors.navy : '#fff', fontFamily: F[700], fontSize: 14 }}>
            {owner ? short(owner) : 'Connect wallet'}
          </Text>
        </Pressable>
      </View>
      <Modal visible={menu} animationType="slide" transparent onRequestClose={() => setMenu(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(11,26,46,0.42)', justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityLabel="Close wallet menu"
            accessibilityRole="button"
            onPress={() => setMenu(false)}
            style={{ flex: 1 }}
          />
          <SafeAreaView
            edges={['bottom']}
            style={{ backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '90%' }}
          >
            <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
              <View style={s.row}>
                <Text style={s.h2}>{owner ? 'Your wallet' : 'Connect wallet'}</Text>
                <Button kind="ghost" size="medium" title="Done" onPress={() => setMenu(false)} />
              </View>
              {owner ? (
                <>
                  <Text selectable numberOfLines={1} adjustsFontSizeToFit style={[s.mono, { fontSize: 14 }]}>
                    {owner}
                  </Text>
                  {seeker.data ? (
                    <Text style={s.muted}>
                      {seeker.data.genesisToken.holds
                        ? 'Seeker Genesis #' + seeker.data.genesisToken.memberNumber
                        : 'No Seeker Genesis Token in this wallet'}{' '}
                      · SKR {usd(seeker.data.skr.priceUsd, 4)} (CoinGecko)
                    </Text>
                  ) : null}
                  <Button
                    title="Your positions"
                    size="medium"
                    kind="secondary"
                    onPress={() => {
                      setMenu(false)
                      router.push('/positions')
                    }}
                  />
                  <Button
                    title="Price alerts"
                    kind="secondary"
                    size="medium"
                    onPress={() => {
                      setMenu(false)
                      router.push('/alerts')
                    }}
                  />
                  <Button
                    title="Disconnect"
                    kind="danger"
                    size="medium"
                    onPress={() => {
                      setMenu(false)
                      void wallet.disconnect()
                    }}
                  />
                </>
              ) : (
                <>
                  <Text style={s.muted}>
                    Connect to see positions and use the advisor. You can explore pools and preview a deposit without a
                    wallet.
                  </Text>
                  <Button title="Seeker Wallet" busy={busy} onPress={() => connect()} />
                  <Button title="Other wallet" kind="secondary" busy={busy} onPress={() => connect(true)} />
                  {walletError ? <ErrorBox error={walletError} /> : null}
                </>
              )}
              <Button
                kind="ghost"
                size="medium"
                title="About & risks"
                onPress={() => {
                  setMenu(false)
                  router.push('/about')
                }}
              />
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>
      <ScrollView
        contentContainerStyle={[s.scroll, { gap: 14, paddingHorizontal: 16, paddingTop: 14 }]}
        refreshControl={
          <RefreshControl
            refreshing={pull}
            onRefresh={() => {
              setPull(true)
              void refresh().finally(() => setPull(false))
            }}
          />
        }
      >
        {owner && positions.isLoading ? <Text style={s.small}>Checking your positions…</Text> : null}
        {owner && positions.error && !featured.error ? (
          <ErrorBox error={positions.error} onRetry={() => positions.refetch()} />
        ) : null}
        {owner && list.length ? (
          <>
            <View style={{ gap: 5 }}>
              <Label>Portfolio value</Label>
              <BigNumber value={usd(total)} size={43} />
              <Text style={s.text}>
                Includes <Text style={{ color: colors.gain, fontFamily: F[700] }}>{feeText(unclaimed)}</Text> in
                unclaimed fees
              </Text>
            </View>
            {list.map((p) => (
              <PositionCard key={p.positionMint} p={p} logos={logos} />
            ))}
            <AskAdvisor budget={budget} hasPositions />
            {suggestions
              .filter((x) => x.tone !== 'accent')
              .map((x) => (
                <SuggestionCard key={x.id} x={x} />
              ))}
          </>
        ) : null}
        <View style={{ gap: 4 }}>
          <View style={s.row}>
            <Text style={s.h1}>{list.length ? 'More pools' : 'Orca pools'}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/pools')}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}
            >
              <Text style={{ fontFamily: F[700], fontSize: 15, color: colors.accent }}>All pools</Text>
            </Pressable>
          </View>
          <Text style={s.muted}>Start with USDC. Orca swaps part for the other token. Keep SOL for network costs.</Text>
        </View>
        <View style={{ gap: 9 }}>
          <View style={[s.row, { flexWrap: 'wrap' }]}>
            <Text style={[s.small, { fontFamily: F[600] }]}>Fee APR · daily fees on</Text>
            <View style={{ flexDirection: 'row', padding: 3, backgroundColor: colors.card, borderRadius: 13 }}>
              {[100, 1000, 10000].map((n) => (
                <Pressable
                  key={n}
                  accessibilityRole="button"
                  accessibilityLabel={'Preview fees on ' + n + ' dollars'}
                  accessibilityState={{ selected: n === budget }}
                  onPress={() => setBudget(n)}
                  style={{
                    backgroundColor: budget === n ? colors.navy : colors.card,
                    borderRadius: 11,
                    paddingHorizontal: 11,
                    minHeight: 44,
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 14, fontFamily: F[700], color: budget === n ? '#fff' : colors.text2 }}>
                    {n === 100 ? '$100' : n === 1000 ? '$1k' : '$10k'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          {featured.isLoading ? <Loading label="Loading Orca pools…" /> : null}
          {featured.error ? <ErrorBox error={featured.error} onRetry={() => void refresh()} /> : null}
          {pools.map((p) => (
            <FeaturedCard key={p.address} p={p} budget={budget} />
          ))}
          {featured.data && pools.length < 4 ? (
            <Button
              title="Some pools unavailable · Retry"
              kind="secondary"
              size="medium"
              onPress={() => featured.refetch()}
            />
          ) : null}
          {pools.length ? (
            <Text style={s.small}>
              Pool averages from 24h trading fees, annualized. Your range changes earnings. Price losses can exceed
              fees.
            </Text>
          ) : null}
        </View>
        {!list.length ? <AskAdvisor budget={budget} hasPositions={false} /> : null}
        {suggestions
          .filter((x) => x.tone === 'accent')
          .map((x) => (
            <SuggestionCard key={x.id} x={x} />
          ))}
        <Spoiler title="How we estimate risk">
          <Text style={s.muted}>
            Price risk uses daily volatility from 7 days of hourly prices. Lower is under 1%, medium is 1% to under 3%,
            high is 3% or more. These are Yield AI thresholds. Check token, issuer and liquidity risks separately in
            each pool.
          </Text>
        </Spoiler>
        {featured.data ? <CoinGeckoAttribution attribution={featured.data.attribution} /> : null}
        <Button kind="ghost" size="medium" title="About & risks" onPress={() => router.push('/about')} />
      </ScrollView>
    </SafeAreaView>
  )
}
