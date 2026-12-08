import { useState } from 'react'
import { ScrollView, Text, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Chip, CoinGeckoAttribution, ErrorBox, KV, Loading, Sources } from '@/components/ui'
import { PriceChart } from '@/components/price-chart'
import { colors, s } from '@/constants/theme'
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
  const need = (t: typeof A, raw: string | bigint) => ({ mint: t.mint, symbol: t.symbol, decimals: t.decimals, needRaw: BigInt(raw) })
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
    return { haveA, haveB, sol: Number(bal.data.lamports) / 1e9, max, ...shortfalls(bal.data, depositNeeds(plan, deposit, amountUsd)) }
  })()

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
      <Card>
        <Text style={s.h2}>How much (USD)?</Text>
        <TextInput
          style={s.input}
          keyboardType="decimal-pad"
          value={amountText}
          onChangeText={setAmountText}
          accessibilityLabel="Deposit amount in US dollars"
        />
        {!valid ? (
          <Text style={[s.small, { color: colors.warn }]}>Enter an amount between $1 and $1,000,000,000.</Text>
        ) : null}
        <View style={s.rowWrap}>
          <Chip label="Stay in range for…" selected={mode === 'days'} onPress={() => setMode('days')} />
          <Chip label="Range width" selected={mode === 'width'} onPress={() => setMode('width')} />
        </View>
        {mode === 'days' ? (
          <View style={s.rowWrap}>
            {DAYS.map((d) => (
              <Chip key={d} label={`${d} d`} selected={target === d} onPress={() => setTarget(d)} />
            ))}
          </View>
        ) : (
          <View style={s.rowWrap}>
            {WIDTHS.map((w) => (
              <Chip key={w} label={`±${w} %`} selected={width === w} onPress={() => setWidth(w)} />
            ))}
          </View>
        )}
      </Card>

      {q.isLoading ? <Loading label="Computing from CoinGecko history…" /> : null}
      {q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : null}

      {plan ? (
        <>
          <Card>
            <Text style={s.h2}>Your range</Text>
            <KV
              k="Lower"
              v={`${price(plan.range.lowerPrice)} ${plan.pool.tokenB.symbol}`}
              hint={pct(plan.range.lowerPct, 1, true)}
            />
            <KV
              k="Upper"
              v={`${price(plan.range.upperPrice)} ${plan.pool.tokenB.symbol}`}
              hint={pct(plan.range.upperPct, 1, true)}
            />
            <KV k="Now" v={`${price(plan.pool.price)} ${plan.pool.tokenB.symbol}`} />
            {candles.data ? (
              <PriceChart
                candles={candles.data.candles}
                lower={plan.range.lowerPrice}
                upper={plan.range.upperPrice}
                entry={plan.pool.price}
                label="Last 7 days with your range"
              />
            ) : null}
            <KV
              k="Volatility (daily)"
              v={pct(plan.volatility.sigmaDaily * 100, 2)}
              hint={`${plan.volatility.candlesUsed} hourly CoinGecko candles · annual ${pct(plan.volatility.sigmaAnnual * 100, 0)}`}
            />
            <KV
              k="Expected time in range"
              v={days(plan.expectedDaysInRange.days)}
              hint="estimate: (half-width / daily σ)²"
            />
          </Card>

          <Card>
            <Text style={s.h2}>Fees (estimate)</Text>
            <KV k="Per day while in range" v={usd(plan.fees.feesPerDayUsd)} />
            <KV k="Fee APR while in range" v={pct(plan.fees.feeAprPct, 0)} />
            <KV k="Your share of active liquidity" v={pct(plan.fees.share * 100, 3)} />
            <Text style={s.small}>{plan.fees.method}</Text>
            {plan.fees.assumptions.map((a) => (
              <Text key={a} style={s.small}>
                • {a}
              </Text>
            ))}
            <CoinGeckoAttribution attribution={q.data?.attribution} />
          </Card>

          <Card>
            <Text style={s.h2}>What if the price moves? (vs just holding)</Text>
            {plan.scenarios.scenarios.map((sc) => (
              <View
                key={sc.label}
                style={s.row}
                accessible
                accessibilityLabel={`${sc.label}: position ${usd(sc.positionUsd)}, hold ${usd(sc.holdUsd)}, ${sc.composition}`}
              >
                <Text style={[s.text, { width: 86 }]}>{sc.label}</Text>
                <Text style={[s.text, { flex: 1, textAlign: 'right' }]}>{usd(sc.positionUsd)}</Text>
                <Text
                  style={[
                    s.small,
                    { width: 80, textAlign: 'right', color: sc.vsHoldUsd < -0.005 ? colors.warn : colors.muted },
                  ]}
                >
                  {usd(sc.vsHoldUsd)}
                </Text>
                <Text style={[s.small, { width: 110, textAlign: 'right' }]}>{sc.composition}</Text>
              </View>
            ))}
            <Text style={s.small}>Fees not included. {plan.scenarios.assumptions[0]}</Text>
          </Card>

          {plan.backtest ? (
            <Card>
              <Text style={s.h2}>Backtest, last {Math.round(plan.backtest.hours / 24)} days</Text>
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
            </Card>
          ) : null}

          <Card style={{ borderColor: colors.warn }}>
            <Text style={s.h2}>Risk, in plain words</Text>
            {plan.risk.map((r) => (
              <Text key={r} style={s.text}>
                • {r}
              </Text>
            ))}
          </Card>

          <Card>
            <Text style={s.h2}>Deposit with</Text>
            <View style={s.rowWrap}>
              <Chip
                label={`${plan.pool.tokenB.symbol} only`}
                selected={deposit === 'B'}
                onPress={() => setDeposit('B')}
              />
              <Chip
                label={`${plan.pool.tokenA.symbol} only`}
                selected={deposit === 'A'}
                onPress={() => setDeposit('A')}
              />
              <Chip label="Both tokens" selected={deposit === 'both'} onPress={() => setDeposit('both')} />
            </View>
            {deposit === 'both' ? (
              <Text style={s.muted}>
                {amount(plan.deposit.amountA, plan.pool.tokenA.symbol)} +{' '}
                {amount(plan.deposit.amountB, plan.pool.tokenB.symbol)}
              </Text>
            ) : (
              <Text style={s.muted}>
                The right share is swapped on Orca first (in the same or the next transaction).
              </Text>
            )}
            {funds ? (
              <View style={{ gap: 4 }}>
                <Text style={s.small}>
                  In your wallet: {amount(funds.haveA, plan.pool.tokenA.symbol)} ·{' '}
                  {amount(funds.haveB, plan.pool.tokenB.symbol)} · {amount(funds.sol, 'SOL')}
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
                {funds.max >= 1 && (funds.tokens.length > 0 || amountUsd > funds.max) ? (
                  <Button
                    kind="secondary"
                    title={`Use the most your wallet covers: ${usd(funds.max)}`}
                    onPress={() => setAmountText(String(funds.max))}
                  />
                ) : null}
              </View>
            ) : bal.isLoading && owner ? (
              <Text style={s.small}>Reading your wallet balance…</Text>
            ) : null}
            <Button
              title={wallet.account ? 'Review & sign' : 'Connect a wallet to continue'}
              disabled={!wallet.account || plan.guard.verdict === 'blocked' || !!funds?.tokens.length}
              onPress={() => startOpen(plan, deposit, amountUsd)}
            />
          </Card>
          <Sources sources={q.data!.sources} asOf={q.data!.asOf} />
        </>
      ) : null}
    </ScrollView>
  )
}
