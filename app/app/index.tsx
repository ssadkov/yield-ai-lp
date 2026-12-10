import { useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { Image } from 'expo-image'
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
import { RangeBar, statusText } from '@/components/position-ui'
import { colors, F, s, shadow } from '@/constants/theme'
import { api } from '@/lib/api'
import { advise, holdingsFrom, perDay, type Suggestion } from '@/lib/advisor'
import { walletAmounts } from '@/lib/balances'
import { pct, short, usd } from '@/lib/format'
import { startAction } from '@/lib/position-actions'
import type { FeaturedRow, PositionView } from '@/lib/types'

const LOGO = require('@/assets/yield/logo.png')
const EXAMPLE_USD = 1000

/** "$1,234.56" → ["$1,234", ".56"] for the big balance. */
function splitUsd(n: number): [string, string] {
  const [whole, cents] = n.toFixed(2).split('.')
  return [`$${Number(whole).toLocaleString('en-US')}`, `.${cents}`]
}

function TopBar() {
  return (
    <View style={[s.row, { paddingTop: 6 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Image source={LOGO} style={{ width: 34, height: 34 }} contentFit="contain" accessibilityIgnoresInvertColors />
        <View>
          <Text style={{ fontFamily: F[800], fontSize: 20, color: colors.text, letterSpacing: -0.4 }}>Yield AI</Text>
          <Text style={{ fontFamily: F[500], fontSize: 12, color: colors.muted }}>Liquidity on Orca</Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open the AI advisor"
        onPress={() => router.push('/assistant')}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          backgroundColor: colors.navy,
          borderRadius: 999,
          paddingHorizontal: 16,
          paddingVertical: 10,
          minHeight: 44,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Text style={{ color: '#FFFFFF', fontFamily: F[700], fontSize: 15 }}>✦ AI advisor</Text>
      </Pressable>
    </View>
  )
}

function FeaturedCard({ p }: { p: FeaturedRow }) {
  const day = perDay(EXAMPLE_USD, p.feeAprPct)
  const apr = p.feeAprPct === null ? '—' : p.feeAprPct >= 10 ? p.feeAprPct.toFixed(0) : p.feeAprPct.toFixed(1)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${p.name}, ${p.kind}, about ${pct(p.feeAprPct, 0)} a year in fees`}
      onPress={() => router.push(`/pool/${p.address}`)}
      style={({ pressed }) => [
        s.card,
        { backgroundColor: colors.bg, transform: [{ scale: pressed ? 0.985 : 1 }], gap: 12 },
        shadow.card,
      ]}
    >
      <View style={s.row}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
          <TokenPair
            a={{ uri: p.baseImageUrl, symbol: p.baseSymbol }}
            b={{ uri: p.quoteImageUrl, symbol: p.quoteSymbol }}
            size={42}
          />
          <View style={{ flex: 1 }}>
            <Text style={s.h2} numberOfLines={1}>
              {p.baseSymbol} / {p.quoteSymbol}
            </Text>
            <Text style={s.small}>{p.kind}</Text>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <BigNumber value={apr} tail=" %" size={34} color={colors.gain} label={`${apr} percent a year`} />
          <Text style={s.small}>a year in fees</Text>
        </View>
      </View>
      <View
        style={[s.row, { backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 }]}
      >
        <Text style={[s.muted, { color: colors.text2 }]}>
          ${EXAMPLE_USD.toLocaleString('en-US')} earns about{' '}
          <Text style={{ fontFamily: F[700], color: colors.gain }}>{day === null ? '—' : usd(day)}</Text> a day
        </Text>
        <Text style={{ fontFamily: F[700], color: colors.accent, fontSize: 15 }}>Open →</Text>
      </View>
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

function PositionCard({ p, logos }: { p: PositionView; logos: Map<string, string | null | undefined> }) {
  const fees = p.fees.valueUsd ?? 0
  const tone = p.status !== 'in-range' ? 'danger' : p.edge.nearEdge ? 'warn' : 'gain'
  return (
    <View style={[s.card, { backgroundColor: colors.bg, gap: 14 }, shadow.card]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${p.label}, ${statusText(p)}, worth ${usd(p.valueUsd)}`}
        onPress={() => router.push(`/position/${p.positionMint}`)}
        style={{ gap: 14 }}
      >
        <View style={s.row}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TokenPair
              a={{ uri: logos.get(p.tokenA.mint), symbol: p.tokenA.symbol }}
              b={{ uri: logos.get(p.tokenB.mint), symbol: p.tokenB.symbol }}
              size={36}
            />
            <Text style={s.h2}>{p.label}</Text>
          </View>
          <Pill text={statusText(p)} tone={tone} />
        </View>
        <View style={s.row}>
          <BigNumber value={usd(p.valueUsd)} size={34} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: F[800], fontSize: 20, color: colors.gain }}>+{usd(fees)}</Text>
            <Text style={s.small}>earned, not claimed</Text>
          </View>
        </View>
        <RangeBar p={p} />
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button
          title={fees >= 0.01 ? `Claim ${usd(fees)}` : 'Claim'}
          flex
          disabled={fees < 0.01}
          onPress={() => startAction(p, 'claim')}
        />
        <Button title="Manage" kind="secondary" flex onPress={() => router.push(`/position/${p.positionMint}`)} />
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
    } catch (e) {
      setWalletError(e)
    } finally {
      setBusy(false)
    }
  }

  const best = pools.reduce<number | null>(
    (m, p) => (p.feeAprPct !== null && (m === null || p.feeAprPct > m) ? p.feeAprPct : m),
    null,
  )
  const list = positions.data?.positions ?? []
  const total = positions.data?.totalUsd ?? 0
  const earned = list.reduce((sum, p) => sum + (p.fees.valueUsd ?? 0), 0)
  const [whole, cents] = splitUsd(total)

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={[s.scroll, { gap: 18 }]}>
        <TopBar />

        {!owner ? (
          <>
            <View style={{ gap: 6, paddingTop: 8 }}>
              <Label>Earn on Orca</Label>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
                <Text style={{ fontFamily: F[700], fontSize: 22, color: colors.text2 }}>up to</Text>
                <BigNumber value={best === null ? '—' : best.toFixed(0)} tail=" %" size={64} color={colors.gain} />
              </View>
              <Text style={s.text}>
                a year from trading fees, at today&apos;s rate. Pick a pool, choose how much, sign in your wallet.
              </Text>
            </View>

            <View style={{ gap: 10 }}>
              <Button title="Connect wallet to start" onPress={() => connect()} busy={busy} />
              <Button
                title="Other wallet (Phantom, Solflare…)"
                kind="ghost"
                size="medium"
                onPress={() => connect(true)}
                accessibilityHint="Lets you pick any installed Mobile Wallet Adapter wallet"
              />
              {walletError ? <ErrorBox error={walletError} /> : null}
            </View>
          </>
        ) : (
          <View style={{ gap: 4, paddingTop: 8 }}>
            <Label>In your positions</Label>
            <BigNumber value={whole} tail={cents} size={56} label={`Total ${usd(total)}`} />
            {positions.isLoading ? (
              <Text style={s.muted}>Reading your positions on-chain…</Text>
            ) : list.length ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gain }} />
                <Text style={{ fontFamily: F[700], fontSize: 16, color: colors.gain }}>+{usd(earned)} earned</Text>
                <Text style={s.muted}>ready to claim</Text>
              </View>
            ) : (
              <Text style={s.muted}>No positions yet. Pick a pool below to start earning.</Text>
            )}
          </View>
        )}

        {owner && suggestions.length ? (
          <View style={{ gap: 10 }}>
            <Label>For your wallet</Label>
            {suggestions.map((x) => (
              <SuggestionCard key={x.id} x={x} />
            ))}
          </View>
        ) : null}

        {owner && positions.error && !positions.data ? (
          <ErrorBox error={positions.error} onRetry={() => positions.refetch()} />
        ) : null}
        {list.map((p) => (
          <PositionCard key={p.positionMint} p={p} logos={logos} />
        ))}

        <View style={{ gap: 12 }}>
          <Label>{owner ? 'Earn more' : 'Pick what to earn on'}</Label>
          {featured.isLoading ? <Loading label="Asking CoinGecko for pools…" /> : null}
          {featured.error && !featured.data ? (
            <ErrorBox error={featured.error} onRetry={() => featured.refetch()} />
          ) : null}
          {pools.map((p) => (
            <FeaturedCard key={p.address} p={p} />
          ))}
          {featured.data ? (
            <View style={{ gap: 4 }}>
              <Text style={s.small}>
                Fee APR is the whole pool&apos;s average over the last 24 h; your range decides your own share. Not a
                promise.
              </Text>
              <CoinGeckoAttribution attribution={featured.data.attribution} />
            </View>
          ) : null}
          <Button title="All Orca pools" kind="secondary" size="medium" onPress={() => router.push('/pools')} />
        </View>

        <View style={[s.card, { gap: 4 }]}>
          <Spoiler title={owner ? `Wallet ${short(owner)}` : 'More'}>
            {seeker.data ? (
              <Text style={s.small}>
                {seeker.data.genesisToken.holds
                  ? `Seeker Genesis Token ✓ member #${seeker.data.genesisToken.memberNumber}.`
                  : 'No Seeker Genesis Token in this wallet.'}{' '}
                SKR {seeker.data.skr.priceUsd ? usd(seeker.data.skr.priceUsd, 4) : '—'} (CoinGecko).
              </Text>
            ) : null}
            {owner ? (
              <Button title="Price alerts" kind="secondary" size="medium" onPress={() => router.push('/alerts')} />
            ) : null}
            <Button title="About & risks" kind="secondary" size="medium" onPress={() => router.push('/about')} />
            {owner ? (
              <Button title="Disconnect" kind="danger" size="medium" onPress={() => wallet.disconnect()} />
            ) : null}
          </Spoiler>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}
