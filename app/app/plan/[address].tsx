import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  BigNumber,
  Button,
  Card,
  Chip,
  CoinGeckoAttribution,
  ErrorBox,
  KV,
  Label,
  Loading,
  Sources,
  Spoiler,
} from '@/components/ui'
import { PriceChart } from '@/components/price-chart'
import { colors, F, s } from '@/constants/theme'
import { api } from '@/lib/api'
import { amount, days, pct, price, rawFromUi, usd } from '@/lib/format'
import { setIntent } from '@/lib/intent'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import type { Plan } from '@/lib/types'
import { maxDepositUsd, shortfalls, spendable, walletBalances, type DepositNeed } from '@/lib/balances'

const WIDTHS = [2, 5, 10, 15, 20, 30]
const DAYS = [1, 3, 7, 14, 30]

/** Raw token amounts this deposit takes from the wallet (same numbers startOpen sends). */
function depositNeeds(plan: Plan, deposit: 'both' | 'A' | 'B', amountUsd: number): DepositNeed[] {
  const { tokenA: A, tokenB: B } = plan.pool
  const need = (t: typeof A, raw: string | bigint) => ({
    mint: t.mint,
    symbol: t.symbol,
    decimals: t.decimals,
    needRaw: BigInt(raw),
  })
  if (deposit === 'B' && B.priceUsd) return [need(B, rawFromUi(amountUsd / B.priceUsd, B.decimals))]
  if (deposit === 'A' && A.priceUsd) return [need(A, rawFromUi(amountUsd / A.priceUsd, A.decimals))]
  return [need(A, plan.deposit.maxARaw), need(B, plan.deposit.maxBRaw)]
}

function startOpen(plan: Plan, deposit: 'both' | 'A' | 'B', amountUsd: number) {
  const { pool } = plan
  const A = pool.tokenA
  const B = pool.tokenB
  let tokenMaxA = plan.deposit.maxARaw
  let tokenMaxB = plan.deposit.maxBRaw
  let singleToken: 'A' | 'B' | undefined
  if (deposit === 'B' && B.priceUsd) {
    tokenMaxA = '0'
    tokenMaxB = rawFromUi(amountUsd / B.priceUsd, B.decimals)
    singleToken = 'B'
  } else if (deposit === 'A' && A.priceUsd) {
    tokenMaxA = rawFromUi(amountUsd / A.priceUsd, A.decimals)
    tokenMaxB = '0'
    singleToken = 'A'
  }
  setIntent({
    action: 'open',
    title: `Open ${A.symbol}/${B.symbol} ${price(plan.range.lowerPrice)} – ${price(plan.range.upperPrice)}`,
    pool: pool.address,
    tokenMints: [A.mint, B.mint],
    positionMints: [],
    needsDeviceKey: true,
    notes: plan.risk,
    build: (owner, key) =>
      api.txOpen({
        owner,
        pool: pool.address,
        positionMint: key!.address,
        tickLower: plan.range.tickLower,
        tickUpper: plan.range.tickUpper,
        tokenMaxA,
        tokenMaxB,
        singleToken,
        slippageBps: plan.input.slippageBps,
      }),
  })
  router.push('/review')
}

export default function PlanScreen() {
  const { address } = useLocalSearchParams<{ address: string }>()
  const wallet = useSeekerWallet()
  const [amountText, setAmountText] = useState('1000')
  const [mode, setMode] = useState<'days' | 'width'>('days')
  const [width, setWidth] = useState(10)
  const [target, setTarget] = useState(7)
  const [deposit, setDeposit] = useState<'both' | 'A' | 'B'>('B')
  const [walletError, setWalletError] = useState<unknown>(null)
  const amountUsd = Number(amountText.replace(/[^0-9.]/g, ''))
  const valid = Number.isFinite(amountUsd) && amountUsd >= 1 && amountUsd <= 1e9

  const q = useQuery({
    queryKey: ['plan', address, amountUsd, mode, width, target],
    queryFn: () =>
      api.plan({ pool: address, amountUsd, ...(mode === 'width' ? { widthPct: width } : { targetDays: target }) }),
    enabled: valid,
  })
  const candles = useQuery({ queryKey: ['candles', address], queryFn: () => api.candles(address) })
  const plan = q.data?.plan
  const owner = wallet.account?.address
  const mints = plan ? [plan.pool.tokenA.mint, plan.pool.tokenB.mint] : []
  const bal = useQuery({
    queryKey: ['balances', owner, ...mints],
    queryFn: () => walletBalances(owner!, mints),
    enabled: !!owner && mints.length === 2,
    refetchInterval: 30_000,
  })
  const funds = (() => {
    if (!plan || !bal.data) return null
    const { tokenA: A, tokenB: B } = plan.pool
    const ui = (mint: string, d: number) => Number(spendable(bal.data!, mint)) / 10 ** d
    const haveA = ui(A.mint, A.decimals)
    const haveB = ui(B.mint, B.decimals)
    const valA = plan.deposit.amountA * (A.priceUsd ?? 0)
    const valB = plan.deposit.amountB * (B.priceUsd ?? 0)
    const max = maxDepositUsd({
      deposit,
      haveAUsd: haveA * (A.priceUsd ?? 0),
      haveBUsd: haveB * (B.priceUsd ?? 0),
      shareA: valA + valB > 0 ? valA / (valA + valB) : 0.5,
    })
    return {
      haveA,
      haveB,
      sol: Number(bal.data.lamports) / 1e9,
      max,
      ...shortfalls(bal.data, depositNeeds(plan, deposit, amountUsd)),
    }
  })()

  const B = plan?.pool.tokenB.symbol ?? ''
  const A = plan?.pool.tokenA.symbol ?? ''
  const blockedFunds = !!funds?.tokens.length
  const cta = !wallet.account
    ? 'Connect wallet'
    : plan?.guard.verdict === 'blocked'
      ? 'This pool cannot be used'
      : blockedFunds
        ? 'Not enough in your wallet'
        : `Review & sign · ${usd(valid ? amountUsd : null)}`

  return (
    <SafeAreaView style={s.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 130 }]} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 8 }}>
          <Label>How much</Label>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={{ fontFamily: F[800], fontSize: 44, color: colors.muted }}>$</Text>
            <TextInput
              style={{ flex: 1, fontFamily: F[800], fontSize: 44, color: colors.text, padding: 0 }}
              keyboardType="decimal-pad"
              value={amountText}
              onChangeText={setAmountText}
              accessibilityLabel="Deposit amount in US dollars"
            />
          </View>
          {!valid ? (
            <Text style={[s.small, { color: colors.warn }]}>Enter an amount between $1 and $1,000,000,000.</Text>
          ) : null}
          {funds && funds.max >= 1 ? (
            <Pressable accessibilityRole="button" onPress={() => setAmountText(String(funds.max))}>
              <Text style={{ fontFamily: F[600], fontSize: 15, color: colors.accent }}>
                Use the most your wallet covers: {usd(funds.max)}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View style={{ gap: 10 }}>
          <Label>{mode === 'days' ? 'Stay in range for about' : 'Range width'}</Label>
          <View style={s.rowWrap}>
            {mode === 'days'
              ? DAYS.map((d) => <Chip key={d} label={`${d} d`} selected={target === d} onPress={() => setTarget(d)} />)
              : WIDTHS.map((w) => (
                  <Chip key={w} label={`±${w} %`} selected={width === w} onPress={() => setWidth(w)} />
                ))}
          </View>
          <Pressable accessibilityRole="button" onPress={() => setMode(mode === 'days' ? 'width' : 'days')}>
            <Text style={{ fontFamily: F[600], fontSize: 15, color: colors.accent }}>
              {mode === 'days' ? 'Set the range width instead' : 'Choose by days in range instead'}
            </Text>
          </Pressable>
        </View>

        {q.isLoading ? <Loading label="Computing from CoinGecko history…" /> : null}
        {q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : null}

        {plan ? (
          <>
            <View style={[s.card, { backgroundColor: colors.gainSoft, borderColor: colors.gainSoft, gap: 6 }]}>
              <Label>You could earn</Label>
              <BigNumber value={usd(plan.fees.feesPerDayUsd)} tail=" a day" size={48} color={colors.gain} />
              <Text style={s.text}>
                while the price stays in your range ({pct(plan.fees.feeAprPct, 0)} a year). Expected time in range:{' '}
                <Text style={{ fontFamily: F[700] }}>{days(plan.expectedDaysInRange.days)}</Text>.
              </Text>
            </View>

            <Card>
              <View style={s.row}>
                <Text style={s.h2}>Your range</Text>
                <Text style={s.muted}>now {price(plan.pool.price)}</Text>
              </View>
              <View style={{ flexDirection: 'row' }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.small}>Lower {pct(plan.range.lowerPct, 1, true)}</Text>
                  <Text style={{ fontFamily: F[700], fontSize: 20, color: colors.text }}>
                    {price(plan.range.lowerPrice)}
                  </Text>
                </View>
                <View style={{ flex: 1, gap: 2, alignItems: 'flex-end' }}>
                  <Text style={s.small}>Upper {pct(plan.range.upperPct, 1, true)}</Text>
                  <Text style={{ fontFamily: F[700], fontSize: 20, color: colors.text }}>
                    {price(plan.range.upperPrice)}
                  </Text>
                </View>
              </View>
              {candles.data ? (
                <PriceChart
                  candles={candles.data.candles}
                  lower={plan.range.lowerPrice}
                  upper={plan.range.upperPrice}
                  entry={plan.pool.price}
                  label={`${A} in ${B}, last 7 days with your range`}
                />
              ) : null}
              <Text style={s.small}>
                Below the range you hold only {A}, above it only {B}; outside it earns nothing until you rebalance.
              </Text>
            </Card>

            <View style={s.card}>
              <Spoiler title="What if the price moves?">
                <Text style={s.small}>
                  Your position compared with just holding the same tokens. Fees not included.
                </Text>
                {plan.scenarios.scenarios.map((sc) => (
                  <View
                    key={sc.label}
                    style={{
                      flexDirection: 'row',
                      gap: 12,
                      paddingVertical: 6,
                      borderTopWidth: 1,
                      borderTopColor: colors.border,
                    }}
                    accessible
                    accessibilityLabel={`${sc.label}: position ${usd(sc.positionUsd)}, versus holding ${usd(sc.vsHoldUsd)}, ${sc.composition}`}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[s.text, { fontFamily: F[600] }]}>Price {sc.label}</Text>
                      <Text style={s.small}>{sc.composition}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                      <Text style={[s.text, { fontFamily: F[700] }]}>{usd(sc.positionUsd)}</Text>
                      <Text style={[s.small, { color: sc.vsHoldUsd < -0.005 ? colors.warn : colors.muted }]}>
                        {usd(sc.vsHoldUsd)} vs holding
                      </Text>
                    </View>
                  </View>
                ))}
                <Text style={s.small}>{plan.scenarios.assumptions[0]}</Text>
              </Spoiler>
            </View>

            {plan.backtest ? (
              <View style={s.card}>
                <Spoiler title={`Backtest, last ${Math.round(plan.backtest.hours / 24)} days`}>
                  <KV
                    k="In range (set and forget)"
                    v={pct(plan.backtest.static.inRangeShare * 100, 0)}
                    hint={`est. fees ${usd(plan.backtest.static.estFeesUsd)} · left the range ${plan.backtest.static.rebalances}×`}
                  />
                  <KV
                    k="In range (re-centre on exit)"
                    v={pct(plan.backtest.recentre.inRangeShare * 100, 0)}
                    hint={`est. fees ${usd(plan.backtest.recentre.estFeesUsd)} · ${plan.backtest.recentre.rebalances} rebalances`}
                  />
                  <KV
                    k="End value vs holding"
                    v={`${usd(plan.backtest.static.endValueUsd)} vs ${usd(plan.backtest.holdEndValueUsd)}`}
                  />
                  {plan.backtest.assumptions.slice(0, 3).map((a) => (
                    <Text key={a} style={s.small}>
                      • {a}
                    </Text>
                  ))}
                  <CoinGeckoAttribution />
                </Spoiler>
              </View>
            ) : null}

            <View style={s.card}>
              <Spoiler title="How we estimate">
                <KV k="Your share of active liquidity" v={pct(plan.fees.share * 100, 3)} />
                <KV
                  k="Volatility (daily)"
                  v={pct(plan.volatility.sigmaDaily * 100, 2)}
                  hint={`${plan.volatility.candlesUsed} hourly CoinGecko candles · annual ${pct(plan.volatility.sigmaAnnual * 100, 0)}`}
                />
                <KV k="Expected time in range" v={days(plan.expectedDaysInRange.days)} hint="(half-width ÷ daily σ)²" />
                <Text style={s.small}>{plan.fees.method}</Text>
                {plan.fees.assumptions.map((a) => (
                  <Text key={a} style={s.small}>
                    • {a}
                  </Text>
                ))}
                <CoinGeckoAttribution attribution={q.data?.attribution} />
                <Sources sources={q.data!.sources} asOf={q.data!.asOf} />
              </Spoiler>
            </View>

            <View style={[s.card, { backgroundColor: colors.warnSoft, borderColor: colors.warnSoft }]}>
              <Spoiler title="Risks, in plain words">
                {plan.risk.map((r) => (
                  <Text key={r} style={s.text}>
                    • {r}
                  </Text>
                ))}
              </Spoiler>
            </View>

            <View style={{ gap: 10 }}>
              <Label>Pay with</Label>
              <View style={s.rowWrap}>
                <Chip label={`${B} only`} selected={deposit === 'B'} onPress={() => setDeposit('B')} />
                <Chip label={`${A} only`} selected={deposit === 'A'} onPress={() => setDeposit('A')} />
                <Chip label="Both" selected={deposit === 'both'} onPress={() => setDeposit('both')} />
              </View>
              <Text style={s.muted}>
                {deposit === 'both'
                  ? `${amount(plan.deposit.amountA, A)} + ${amount(plan.deposit.amountB, B)}`
                  : 'The right share is swapped on Orca first (in the same or the next transaction).'}
              </Text>
              {funds ? (
                <View style={{ gap: 4 }}>
                  <Text style={s.small}>
                    In your wallet: {amount(funds.haveA, A)} · {amount(funds.haveB, B)} · {amount(funds.sol, 'SOL')}
                  </Text>
                  {funds.tokens.map((t) => (
                    <Text key={t.symbol} style={[s.small, { color: colors.warn }]}>
                      Not enough {t.symbol}: this needs {amount(t.needUi, t.symbol)}, the wallet has{' '}
                      {amount(t.haveUi, t.symbol)}.
                    </Text>
                  ))}
                  {funds.lowSol ? (
                    <Text style={[s.small, { color: colors.warn }]}>
                      Keep about 0.01 SOL for account rent and network fees (estimate).
                    </Text>
                  ) : null}
                </View>
              ) : bal.isLoading && owner ? (
                <Text style={s.small}>Reading your wallet balance…</Text>
              ) : null}
            </View>
          </>
        ) : null}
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
        {walletError ? <ErrorBox error={walletError} /> : null}
        <Button
          title={cta}
          disabled={wallet.account ? !plan || !valid || plan.guard.verdict === 'blocked' || blockedFunds : false}
          onPress={() => {
            if (!wallet.account)
              return void wallet.connect({ anyWallet: false }).then(() => setWalletError(null), setWalletError)
            if (plan) startOpen(plan, deposit, amountUsd)
          }}
        />
      </View>
    </SafeAreaView>
  )
}
