import { useEffect, useRef, useState } from 'react'
import { Linking, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, Card, Empty, ErrorBox, KV, Label, Loading, Spoiler } from '@/components/ui'
import { colors, F, s } from '@/constants/theme'
import { AppConfig } from '@/constants/app-config'
import { getIntent } from '@/lib/intent'
import { checkResponse, type CheckedTx } from '@/lib/tx-check'
import { generateDeviceKey, type DeviceKey } from '@/lib/sign'
import { executeSigned, resolveEntry } from '@/lib/execute'
import { journal } from '@/lib/use-journal'
import { getTransaction, readAccounts, sendRawTransaction, signatureStatuses, waitForConfirmation } from '@/lib/rpc'
import { collectedFees } from '@/lib/collected'
import { feeText } from '@/lib/opportunities'
import { amount, usd } from '@/lib/format'
import type { JournalEntry } from '@/lib/journal'
import type { TxResponse } from '@/lib/types'

function SummaryLines({ summary }: { summary: TxResponse['summary'] }) {
  const lines: [string, string][] = []
  const fmtObj = (o: unknown) =>
    o && typeof o === 'object'
      ? Object.entries(o as Record<string, number>)
          .map(
            ([k, v]) =>
              `${typeof v === 'number' ? v.toLocaleString('en-US', { maximumSignificantDigits: 6 }) : v} ${k}`,
          )
          .join(' + ')
      : ''
  if (summary.depositMax) lines.push(['Deposit up to', fmtObj(summary.depositMax)])
  if (summary.withdraw) lines.push(['Withdraw (estimate)', fmtObj(summary.withdraw)])
  if (summary.collected) lines.push(['Fees collected', fmtObj(summary.collected)])
  if (summary.collectedFees) lines.push(['Fees collected', fmtObj(summary.collectedFees)])
  if (summary.youReceive) lines.push(['You receive', fmtObj(summary.youReceive)])
  const swap = summary.swap as null | { from: string; amountIn: number; to: string; minOut: number }
  if (swap)
    lines.push([
      'Swap first',
      `${swap.amountIn.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${swap.from} → at least ${swap.minOut.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${swap.to}`,
    ])
  const range = (summary.range ?? summary.newRange) as undefined | { lowerPrice: number; upperPrice: number }
  if (range) lines.push(['Range', `${range.lowerPrice.toPrecision(6)} – ${range.upperPrice.toPrecision(6)}`])
  return (
    <View style={{ gap: 6 }}>
      {lines.map(([k, v]) => (
        <KV key={k} k={k} v={v} />
      ))}
    </View>
  )
}

type TokenInfo = NonNullable<ReturnType<typeof getIntent>>['tokens']

/** Fees collected (from chain) and the Yield AI share (from the checked transactions). */
function CollectedLines({
  collected,
  checked,
  tokens,
}: {
  collected: Record<string, bigint> | null
  checked: { txs: CheckedTx[] } | null
  tokens: TokenInfo
}) {
  if (!collected || !tokens) return null
  const fee: Record<string, bigint> = {}
  for (const t of checked?.txs ?? [])
    for (const f of t.result.feeTransfers) fee[f.mint] = (fee[f.mint] ?? 0n) + f.amountRaw
  const fmt = (m: Record<string, bigint>) => {
    let total = 0
    const parts = tokens
      .filter((t) => (m[t.mint] ?? 0n) > 0n)
      .map((t) => {
        const ui = Number(m[t.mint]) / 10 ** t.decimals
        total += ui * (t.priceUsd ?? 0)
        return amount(ui, t.symbol)
      })
    return parts.length ? `${parts.join(' + ')} (${usd(total)})` : null
  }
  const gross = fmt(collected)
  const ours = fmt(fee)
  return (
    <View style={{ gap: 6 }}>
      <KV k="Fees collected" v={gross ?? 'none'} hint="read from the confirmed transaction" />
      {ours ? <KV k="Yield AI fee" v={ours} hint="sent in the same transaction" /> : null}
      {gross ? (
        <Text style={s.small}>Collected fees go to your wallet; a rebalance re-deposits only the principal.</Text>
      ) : null}
    </View>
  )
}

export default function Review() {
  const intent = getIntent()
  const wallet = useSeekerWallet()
  const qc = useQueryClient()
  const [pending, setPending] = useState<JournalEntry[] | null>(null)
  const [res, setRes] = useState<TxResponse | null>(null)
  const [checked, setChecked] = useState<{ ok: boolean; txs: CheckedTx[]; violations: string[] } | null>(null)
  const [key, setKey] = useState<DeviceKey | undefined>()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [done, setDone] = useState<JournalEntry | null>(null)
  const [collected, setCollected] = useState<Record<string, bigint> | null>(null)

  // After claim / close / rebalance: what the collect-fee instructions actually paid out, from chain.
  useEffect(() => {
    if (!done || !checked || !intent || intent.action === 'open') return
    const sent = done.txs
      .map((t, i) => ({ t, wire: checked.txs[i]?.bytes }))
      .filter(
        (x): x is { t: (typeof done.txs)[number]; wire: Uint8Array } =>
          x.t.status === 'confirmed' && !!x.t.txId && !!x.wire,
      )
    if (!sent.length) return
    let stop = false
    const getTx = async (id: string) => {
      for (let i = 0; i < 6 && !stop; i++) {
        const tx = await getTransaction(id).catch(() => null)
        if (tx) return tx
        await new Promise((r) => setTimeout(r, 2000))
      }
      return null
    }
    collectedFees(
      sent.map((x) => ({ wire: x.wire, txId: x.t.txId! })),
      getTx,
    )
      .then((c) => !stop && setCollected(c))
      .catch(() => undefined)
    return () => {
      stop = true
    }
  }, [done, checked, intent])

  useEffect(() => {
    journal.unresolved().then(setPending)
  }, [])

  // Build and check the unsigned transactions as soon as the screen opens: one tap less, nothing is signed here.
  const autoPrepared = useRef(false)
  useEffect(() => {
    if (autoPrepared.current || !pending || pending.length > 0 || !wallet.account?.address || !intent) return
    autoPrepared.current = true
    void prepare()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, wallet.account?.address])

  if (!intent) return <Empty text="Nothing to review. Start from a pool or a position." />
  const owner = wallet.account?.address

  async function prepare() {
    if (!owner || !intent) return
    setBusy(true)
    setError(null)
    setRes(null)
    setChecked(null)
    try {
      const k = intent.needsDeviceKey ? await generateDeviceKey() : undefined
      setKey(k)
      const r = await intent.build(owner, k)
      const c = await checkResponse(r, {
        owner,
        pool: intent.pool,
        tokenMints: intent.tokenMints,
        positionMints: [...intent.positionMints, ...(k ? [k.address] : [])],
        extraSigners: k ? [k.address] : [],
        readAccounts: (a) => readAccounts(a),
      })
      setRes(r)
      setChecked(c)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  async function sign() {
    if (!res || !checked?.ok || !intent) return
    setBusy(true)
    setError(null)
    try {
      const entry = await executeSigned(
        {
          action: intent.action,
          pool: intent.pool,
          positionMint: intent.positionMints[0] ?? key?.address,
          opening: owner && intent.opening ? { owner, prices: intent.opening.prices } : undefined,
          expiresAt: res.expiresAt,
          txs: checked.txs.map((t, i) => ({ bytes: t.bytes, label: res.details[i]?.label ?? `tx ${i + 1}` })),
          deviceKey: key,
        },
        {
          journal,
          signTransactions: (p) => wallet.signTransactions(p),
          send: (b64) => sendRawTransaction(b64),
          waitForConfirmation: (id, b64) =>
            waitForConfirmation(id, undefined, undefined, undefined, () => sendRawTransaction(b64)),
          onProgress: setProgress,
        },
      )
      setDone(entry)
      await qc.invalidateQueries({ queryKey: ['positions'] })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  async function checkPending() {
    if (!pending) return
    setBusy(true)
    try {
      for (const e of pending) await resolveEntry(e, (ids) => signatureStatuses(ids), journal)
      setPending(await journal.unresolved())
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.scroll}>
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 16 }}>
          <View
            style={{
              width: 88,
              height: 88,
              borderRadius: 44,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor:
                done.status === 'confirmed'
                  ? colors.gainSoft
                  : done.status === 'failed'
                    ? colors.dangerSoft
                    : colors.warnSoft,
            }}
          >
            <Text
              style={{
                fontSize: 44,
                fontFamily: F[800],
                color:
                  done.status === 'confirmed' ? colors.gain : done.status === 'failed' ? colors.danger : colors.warn,
              }}
            >
              {done.status === 'confirmed' ? '✓' : done.status === 'failed' ? '✕' : '…'}
            </Text>
          </View>
          <Text style={[s.h1, { fontSize: 32 }]}>
            {done.status === 'confirmed'
              ? intent.action === 'open'
                ? 'Position opened'
                : 'Done'
              : done.status === 'failed'
                ? 'Failed'
                : 'Waiting for confirmation'}
          </Text>
        </View>
        <Card>
          {done.note ? <Text style={s.text}>{done.note}</Text> : null}
          <CollectedLines collected={collected} checked={checked} tokens={intent.tokens} />
          {done.txs.map((t) => (
            <Button
              key={t.txId}
              kind="ghost"
              size="medium"
              title={`${t.label}: ${t.status ?? 'pending'} — view`}
              onPress={() => Linking.openURL(`https://explorer.solana.com/tx/${t.txId}`)}
            />
          ))}
        </Card>
        {done.status === 'confirmed' && intent.action === 'open' && done.positionMint ? (
          <Button title="View position" onPress={() => router.replace(`/position/${done.positionMint}`)} />
        ) : null}
        <Button
          kind={done.status === 'confirmed' && intent.action === 'open' ? 'secondary' : 'primary'}
          title="Back to home"
          onPress={() => router.dismissTo('/')}
        />
      </ScrollView>
    )
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll}>
      <View style={{ gap: 6 }}>
        <Label>Review before signing</Label>
        <Text style={[s.h1, { fontSize: 28 }]}>{intent.title}</Text>
      </View>
      {intent.opening ? (
        <View style={[s.card, { gap: 6 }]}>
          <KV k="Budget" v={usd(intent.opening.budgetUsd)} hint={intent.opening.funding} />
          <KV k="Estimated gross fees" v={feeText(intent.opening.daily) + '/day'} hint="While in range, before costs" />
          <Text style={s.small}>
            Price changes can outweigh fees. Check the actual token limits and swap below before signing.
          </Text>
        </View>
      ) : null}
      {intent.notes?.length ? (
        <View style={s.card}>
          <Spoiler title="What to know">
            {intent.notes.map((n) => (
              <Text key={n} style={s.text}>
                • {n}
              </Text>
            ))}
          </Spoiler>
        </View>
      ) : null}

      {pending && pending.length > 0 ? (
        <Card style={{ borderColor: colors.warn }}>
          <Text style={[s.text, { color: colors.warn, fontWeight: '700' }]}>
            A previous transaction is not resolved yet.
          </Text>
          <Text style={s.muted}>To avoid signing the same thing twice, check it first.</Text>
          <Button title="Check status" kind="secondary" busy={busy} onPress={checkPending} />
        </Card>
      ) : null}

      {!owner ? <Empty text="Connect your wallet on the home screen first." /> : null}

      {owner && !res ? (
        <Button
          title="Prepare transactions"
          busy={busy}
          disabled={!!pending?.length}
          onPress={prepare}
          accessibilityHint="Asks the server to build unsigned transactions and checks them on this phone"
        />
      ) : null}
      {busy && !res ? <Loading label="Building and checking…" /> : null}
      {error ? <ErrorBox error={error} /> : null}

      {res && checked ? (
        <>
          <Card>
            <Text style={s.text}>{res.summary.text}</Text>
            <SummaryLines summary={res.summary} />
            {res.summary.yieldAiFee ? (
              <Text style={[s.text, { color: res.summary.yieldAiFee.transfers.length ? colors.info : colors.muted }]}>
                {res.summary.yieldAiFee.text}
              </Text>
            ) : null}
            {(res.summary.warnings as string[] | undefined)?.map((w) => (
              <Text key={w} style={[s.small, { color: colors.warn }]}>
                ! {w}
              </Text>
            ))}
            <Spoiler title={`${res.transactions.length} transaction${res.transactions.length > 1 ? 's' : ''}`}>
              <Text style={s.small}>
                {res.details.map((d) => `${d.label}, ${d.bytes} bytes`).join('; ')}. You pay the network fee.
                {key ? ' A one-time position key was created on this phone and signs the new position.' : ''}
              </Text>
            </Spoiler>
          </Card>
          <Card
            style={{
              backgroundColor: checked.ok ? colors.gainSoft : colors.dangerSoft,
              borderColor: checked.ok ? colors.gainSoft : colors.danger,
            }}
          >
            <Text
              style={{
                color: checked.ok ? colors.gain : colors.danger,
                fontFamily: F[700],
                fontSize: 15,
                lineHeight: 21,
              }}
            >
              {checked.ok
                ? '✓ Checked on this phone: only your wallet pays and signs; only Orca, token and memo programs; fee only to Yield AI within the pinned share.'
                : '✕ Blocked: this transaction does not match what you asked for.'}
            </Text>
            {checked.violations.map((v) => (
              <Text key={v} style={[s.small, { color: colors.danger }]}>
                {v}
              </Text>
            ))}
            {!AppConfig.feeRecipient ? (
              <Text style={s.small}>
                This build has no Yield AI fee recipient pinned, so any fee transfer is refused.
              </Text>
            ) : null}
          </Card>
          {progress ? <Loading label={progress} /> : null}
          <Button title="Sign with wallet" disabled={!checked.ok} busy={busy} onPress={sign} />
          <Button title="Rebuild" kind="secondary" disabled={busy} onPress={prepare} />
        </>
      ) : null}
    </ScrollView>
  )
}
