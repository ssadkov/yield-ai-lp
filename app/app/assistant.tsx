import { useEffect, useRef, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, Card, Empty, ErrorBox } from '@/components/ui'
import { colors, s } from '@/constants/theme'
import { AppConfig } from '@/constants/app-config'
import { api } from '@/lib/api'
import { aiChat, aiStatus, signIn, type AiStatus } from '@/lib/ai/client'
import { newHistory, runTurn, type ChatMessage } from '@/lib/ai/agent'
import type { ProposedAction } from '@/lib/ai/tools'
import { getTransaction } from '@/lib/rpc'
import { usd } from '@/lib/format'

const STARTERS = [
  'What range width should I use for a week in cbBTC/USDC?',
  'Is it safe to LP this token? (paste a mint)',
  'Why did my position leave the range?',
  'What did my positions earn so far?',
]
const TOKEN_KEY = 'ylp:ai:session:v1'

type UiMsg = { role: 'user' | 'assistant'; text: string; actions?: ProposedAction[]; tools?: string[] }

function ActionCard({ a }: { a: ProposedAction }) {
  const label =
    a.action === 'open'
      ? `Plan and open${a.widthPct ? ` ±${a.widthPct} %` : a.targetDays ? ` for ~${a.targetDays} days` : ''}`
      : a.action === 'rebalance'
        ? 'Review rebalance'
        : a.action === 'claim'
          ? 'Review claim'
          : 'Review close'
  const go = () => {
    if (a.action === 'open' && a.pool) router.push(`/plan/${a.pool}`)
    else if (a.positionMint)
      router.push(`/position/${a.positionMint}${a.action === 'rebalance' ? '?action=rebalance' : ''}`)
  }
  return (
    <Card style={{ borderColor: colors.accent }}>
      <Text style={s.small}>Proposed by the assistant — you review and sign it yourself</Text>
      <Text style={s.text}>{a.reason}</Text>
      <Button title={label} onPress={go} />
    </Card>
  )
}

export default function Assistant() {
  const wallet = useSeekerWallet()
  const owner = wallet.account?.address
  const params = useLocalSearchParams<{ position?: string; prompt?: string }>()
  const [token, setToken] = useState<string | null>(null)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [msgs, setMsgs] = useState<UiMsg[]>([])
  const [text, setText] = useState(
    params.prompt ??
      (params.position ? `Explain my position ${params.position}: is it close to leaving the range?` : ''),
  )
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<unknown>(null)
  const history = useRef<ChatMessage[]>(newHistory())

  useEffect(() => {
    AsyncStorage.getItem(TOKEN_KEY)
      .then((raw) => {
        if (!raw) return
        const t = JSON.parse(raw) as { token: string; expiresAt: number; wallet: string }
        if (t.expiresAt > Date.now() && t.wallet === owner) setToken(t.token)
      })
      .catch(() => {})
  }, [owner])

  useEffect(() => {
    if (token) aiStatus(token).then(setStatus).catch(setError)
  }, [token])

  if (!owner)
    return (
      <Empty text="Connect your wallet first: the assistant reads your positions and your allowance is per wallet." />
    )

  async function doSignIn() {
    setBusy(true)
    setError(null)
    try {
      const r = await signIn(owner!, (m) => wallet.signMessages(m))
      await AsyncStorage.setItem(TOKEN_KEY, JSON.stringify({ ...r, wallet: owner }))
      setToken(r.token)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  async function send(q: string) {
    if (!token || !status || !q.trim()) return
    setBusy(true)
    setError(null)
    setMsgs((m) => [...m, { role: 'user', text: q }])
    setText('')
    try {
      const r = await runTurn({
        history: history.current,
        userText: q,
        model: status.provider.model ?? '',
        chat: async (body) => {
          const out = await aiChat(token, body)
          setStatus((st) => (st ? { ...st, allowance: { ...st.allowance, ...out.allowance } } : st))
          return out
        },
        tools: { api, owner, getTransaction: (sig) => getTransaction(sig) },
        onStatus: setProgress,
      })
      setMsgs((m) => [...m, { role: 'assistant', text: r.text, actions: r.actions, tools: r.toolsUsed }])
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  const a = status?.allowance
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <Card style={{ borderColor: colors.warn }}>
          <Text style={[s.small, { color: colors.warn, fontWeight: '700' }]} accessibilityRole="text">
            Standard mode · not end-to-end encrypted
          </Text>
          <Text style={s.small}>
            {status?.privacy.text ??
              'Messages go through the Yield AI LP server to the AI provider. They are not stored or logged by the server, but they are not end-to-end encrypted.'}
          </Text>
          <Text style={s.small}>
            The assistant proposes; it never signs. Every action opens the normal Review & sign screen.
          </Text>
        </Card>

        {!token ? (
          <Card>
            <Text style={s.text}>Sign in once with your wallet (a message signature, no transaction, no fee).</Text>
            <Button title="Sign in with wallet" busy={busy} onPress={doSignIn} />
          </Card>
        ) : null}

        {status && !status.provider.configured ? (
          <Card>
            <Text style={[s.text, { color: colors.warn }]}>The AI provider is not configured on this server yet.</Text>
          </Card>
        ) : null}

        {msgs.length === 0 && token ? (
          <View style={{ gap: 8 }}>
            {STARTERS.map((q) => (
              <Pressable key={q} accessibilityRole="button" onPress={() => send(q)} style={[s.card, { padding: 12 }]}>
                <Text style={s.text}>{q}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {msgs.map((m, i) => (
          <View key={i} style={{ gap: 6, alignItems: m.role === 'user' ? 'flex-end' : 'stretch' }}>
            <View
              style={[s.card, { backgroundColor: m.role === 'user' ? colors.cardAlt : colors.card, maxWidth: '92%' }]}
            >
              <Text style={s.text} selectable>
                {m.text}
              </Text>
              {m.tools?.length ? <Text style={s.small}>Tools: {Array.from(new Set(m.tools)).join(', ')}</Text> : null}
            </View>
            {m.actions?.map((act, j) => (
              <ActionCard key={j} a={act} />
            ))}
          </View>
        ))}
        {progress ? <Text style={s.muted}>{progress}</Text> : null}
        {error ? <ErrorBox error={error} /> : null}

        {token ? (
          <View style={{ gap: 8 }}>
            <TextInput
              style={[s.input, { minHeight: 48 }]}
              placeholder="Ask about your positions, a pool or a token…"
              placeholderTextColor={colors.muted}
              value={text}
              onChangeText={setText}
              multiline
              accessibilityLabel="Message to the assistant"
            />
            <Button
              title="Send"
              busy={busy}
              disabled={!text.trim() || !status?.provider.configured || a?.allowed === false}
              onPress={() => send(text)}
            />
          </View>
        ) : null}

        {a ? (
          <Text style={s.small}>
            Free today: {Math.max(0, a.freePerDay - a.usedToday)}/{a.freePerDay} · Credits from your LP fees:{' '}
            {Math.max(0, a.feeCredits - a.feeCreditsUsed)} ({usd(a.feesPaidUsd)} paid in Yield AI fees over{' '}
            {a.feeTxCount} claim{a.feeTxCount === 1 ? '' : 's'}). Your LP fees pay for your AI.
          </Text>
        ) : null}
        {AppConfig.feeRecipient ? null : (
          <Text style={s.small}>This build has no fee recipient pinned, so no fee credits can be earned.</Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
