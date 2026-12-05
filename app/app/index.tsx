import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, Card, Chip, CoinGeckoAttribution, Empty, ErrorBox, Loading, Sources } from '@/components/ui'
import { colors, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { pct, short, usd } from '@/lib/format'
import type { FinderRow } from '@/lib/types'

function PoolRow({ p }: { p: FinderRow }) {
  const verdictColor =
    p.guard.verdict === 'ok' ? colors.accent : p.guard.verdict === 'warn' ? colors.warn : colors.danger
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${p.name}${p.isDefault ? ', default pool' : ''}, TVL ${usd(p.tvlUsd)}, 24 hour volume ${usd(p.volume24hUsd)}, fee APR ${pct(p.feeAprPct, 0)}, pool guard ${p.guard.verdict}`}
      onPress={() => router.push(`/pool/${p.address}`)}
      style={({ pressed }) => [s.card, { opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={s.row}>
        <Text style={s.h2}>
          {p.name}
          {p.isDefault ? <Text style={[s.small, { color: colors.accent }]}> default</Text> : null}
        </Text>
        <Text style={{ color: verdictColor, fontWeight: '700', fontSize: 12 }}>{p.guard.verdict.toUpperCase()}</Text>
      </View>
      <View style={s.row}>
        <Text style={s.muted}>TVL {usd(p.tvlUsd)}</Text>
        <Text style={s.muted}>Vol 24h {usd(p.volume24hUsd)}</Text>
        <Text style={s.muted}>Fee {p.feeRatePct === null ? '—' : `${p.feeRatePct.toFixed(2)} %`}</Text>
      </View>
      <View style={s.row}>
        <Text style={s.muted}>Fee APR {pct(p.feeAprPct, 0)} (estimate)</Text>
        <Text style={s.muted}>24h {pct(p.priceChange24hPct, 1, true)}</Text>
      </View>
      {p.guard.verdict !== 'ok' && p.guard.reasons[0] ? <Text style={s.small}>{p.guard.reasons[0]}</Text> : null}
    </Pressable>
  )
}

export default function Home() {
  const wallet = useSeekerWallet()
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [tab, setTab] = useState<'top' | 'trending'>('top')
  const [sort, setSort] = useState<'volume' | 'tvl' | 'feeApr'>('volume')
  const [busy, setBusy] = useState(false)
  const [walletError, setWalletError] = useState<unknown>(null)

  const seeker = useQuery({
    queryKey: ['seeker', wallet.account?.address],
    queryFn: () => api.seeker(wallet.account!.address),
    enabled: !!wallet.account,
    staleTime: 10 * 60_000,
  })
  const finder = useQuery({
    queryKey: ['pools', tab, submitted, sort],
    queryFn: () => (tab === 'trending' && !submitted ? api.trending() : api.findPools(submitted || undefined, sort)),
  })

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

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
      <Card>
        <Text style={s.h1}>Concentrated liquidity, watched for you</Text>
        <Text style={s.muted}>
          Plan an Orca Whirlpool range from real volatility, open it from your wallet, get a push before price leaves
          it.
        </Text>
        {wallet.account ? (
          <View style={{ gap: 8 }}>
            <Text style={s.text} accessibilityLabel={`Connected wallet ${wallet.account.address}`}>
              Wallet {short(wallet.account.address)}
            </Text>
            <View style={s.rowWrap}>
              <Button title="Your positions" onPress={() => router.push('/positions')} />
              <Button title="Alerts" kind="secondary" onPress={() => router.push('/alerts')} />
              <Button title="AI assistant" kind="secondary" onPress={() => router.push('/assistant')} />
              <Button title="Disconnect" kind="secondary" onPress={() => wallet.disconnect()} />
            </View>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Button
              title="Connect wallet"
              onPress={() => connect()}
              busy={busy}
              accessibilityHint="Opens the Seeker wallet through Mobile Wallet Adapter"
            />
            <Button
              title="Other wallet (Phantom, Solflare…)"
              kind="secondary"
              onPress={() => connect(true)}
              accessibilityHint="Lets you pick any installed Mobile Wallet Adapter wallet"
            />
          </View>
        )}
        {walletError ? <ErrorBox error={walletError} /> : null}
      </Card>

      {seeker.data ? (
        <Card>
          <View style={s.row}>
            <Text style={s.h2}>{seeker.data.genesisToken.holds ? 'Seeker Genesis Token ✓' : 'Seeker'}</Text>
            <Text style={s.muted}>SKR {seeker.data.skr.priceUsd ? usd(seeker.data.skr.priceUsd, 4) : '—'}</Text>
          </View>
          <Text style={s.small}>
            {seeker.data.genesisToken.holds
              ? `Verified on-chain: member #${seeker.data.genesisToken.memberNumber} of the Seeker Genesis Token group.`
              : 'No Seeker Genesis Token in this wallet.'}{' '}
            SKR price by CoinGecko.
          </Text>
        </Card>
      ) : null}

      <Card>
        <Text style={s.h2}>Find an Orca pool</Text>
        <TextInput
          style={s.input}
          placeholder="Token symbol or mint (e.g. SOL, cbBTC)"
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
          <Chip
            label="Top Orca pools"
            selected={tab === 'top' && !submitted}
            onPress={() => {
              setTab('top')
              setSubmitted('')
              setQuery('')
            }}
          />
          <Chip
            label="Trending"
            selected={tab === 'trending' && !submitted}
            onPress={() => {
              setTab('trending')
              setSubmitted('')
              setQuery('')
            }}
          />
          {submitted ? (
            <Chip
              label={`“${submitted}” ✕`}
              selected
              onPress={() => {
                setSubmitted('')
                setQuery('')
              }}
            />
          ) : null}
        </View>
        {tab === 'top' || submitted ? (
          <View style={s.rowWrap}>
            <Text style={s.small}>Sort:</Text>
            <Chip label="Volume" selected={sort === 'volume'} onPress={() => setSort('volume')} />
            <Chip label="TVL" selected={sort === 'tvl'} onPress={() => setSort('tvl')} />
            <Chip label="Fee APR" selected={sort === 'feeApr'} onPress={() => setSort('feeApr')} />
          </View>
        ) : null}
        <CoinGeckoAttribution attribution={finder.data?.attribution} />
      </Card>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/pool/HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM')}
        style={[s.card, { borderColor: colors.accent }]}
      >
        <Text style={s.h2}>cbBTC / USDC · 0.04 %</Text>
        <Text style={s.muted}>
          Default pool. Earn fees from BTC volatility; below the range you hold cbBTC, above it USDC.
        </Text>
      </Pressable>

      {finder.isLoading ? <Loading label="Asking CoinGecko for pools…" /> : null}
      {finder.error ? <ErrorBox error={finder.error} onRetry={() => finder.refetch()} /> : null}
      {finder.data && finder.data.pools.length === 0 ? (
        <Empty text="No Orca pools found for that token on CoinGecko." />
      ) : null}
      {finder.data?.pools.map((p) => (
        <PoolRow key={p.address} p={p} />
      ))}
      {finder.data ? <Sources sources={finder.data.sources} asOf={finder.data.asOf} /> : null}
      {finder.data?.note ? <Text style={s.small}>{finder.data.note}</Text> : null}

      <Button title="About & risks" kind="secondary" onPress={() => router.push('/about')} />
    </ScrollView>
  )
}
