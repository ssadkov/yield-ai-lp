import { useEffect, useState } from 'react'
import { Linking, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, Card, Empty, ErrorBox, KV, Loading } from '@/components/ui'
import { colors, s } from '@/constants/theme'
import { AppConfig } from '@/constants/app-config'
import { getIntent } from '@/lib/intent'
import { checkResponse, type CheckedTx } from '@/lib/tx-check'
import { generateDeviceKey, type DeviceKey } from '@/lib/sign'
import { executeSigned, resolveEntry } from '@/lib/execute'
import { journal } from '@/lib/use-journal'
import { readAccounts, sendRawTransaction, signatureStatuses, waitForConfirmation } from '@/lib/rpc'
import type { JournalEntry } from '@/lib/journal'
import type { TxResponse } from '@/lib/types'

function SummaryLines({ summary }: { summary: TxResponse['summary'] }) {
  const lines: Array<[string, string]> = []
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

  useEffect(() => {
    journal.unresolved().then(setPending)
  }, [])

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
      const collectedRaw: Record<string, bigint> = {}
      for (const [mint, raw] of Object.entries((r.summary.collectedRaw as Record<string, string> | undefined) ?? {}))
        collectedRaw[mint] = BigInt(raw)
      const c = await checkResponse(r, {
        owner,
        pool: intent.pool,
        tokenMints: intent.tokenMints,
        positionMints: [...intent.positionMints, ...(k ? [k.address] : [])],
        extraSigners: k ? [k.address] : [],
        collectedRaw,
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
          expiresAt: res.expiresAt,
          txs: checked.txs.map((t, i) => ({ bytes: t.bytes, label: res.details[i]?.label ?? `tx ${i + 1}` })),
          deviceKey: key,
        },
        {
          journal,
          signTransactions: (p) => wallet.signTransactions(p),
          send: (b64) => sendRawTransaction(b64),
          waitForConfirmation: (id) => waitForConfirmation(id),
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
        <Card style={{ borderColor: done.status === 'confirmed' ? colors.accent : colors.warn }}>
          <Text style={s.h1}>
            {done.status === 'confirmed' ? 'Done' : done.status === 'failed' ? 'Failed' : 'Waiting for confirmation'}
          </Text>
          {done.note ? <Text style={s.text}>{done.note}</Text> : null}
          {done.txs.map((t) => (
            <Button
              key={t.txId}
              kind="secondary"
              title={`${t.label}: ${t.status ?? 'pending'} — view`}
              onPress={() => Linking.openURL(`https://explorer.solana.com/tx/${t.txId}`)}
            />
          ))}
          <Button title="Your positions" onPress={() => router.replace('/positions')} />
        </Card>
      </ScrollView>
    )
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll}>
      <Card>
        <Text style={s.h1}>{intent.title}</Text>
        {intent.notes?.map((n) => (
          <Text key={n} style={s.muted}>
            • {n}
          </Text>
        ))}
      </Card>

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
            <Text style={s.small}>
              {res.transactions.length} transaction{res.transactions.length > 1 ? 's' : ''} (
              {res.details.map((d) => `${d.label}, ${d.bytes} bytes`).join('; ')}). You pay the network fee.
              {key ? ' A one-time position key was created on this phone and signs the new position.' : ''}
            </Text>
          </Card>
          <Card style={{ borderColor: checked.ok ? colors.accent : colors.danger }}>
            <Text style={{ color: checked.ok ? colors.accent : colors.danger, fontWeight: '700' }}>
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
