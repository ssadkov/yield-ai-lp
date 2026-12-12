import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, Card, Chip, ErrorBox, Loading, Pill, Spoiler } from '@/components/ui'
import { colors, s } from '@/constants/theme'
import { AppConfig } from '@/constants/app-config'
import { api } from '@/lib/api'
import { aiChat, aiStatus, signIn, type AiStatus } from '@/lib/ai/client'
import { NearVerifier } from '@/components/near-verifier'
import { privateChat } from '@/lib/ai/private-chat'
import { newHistory, runTurn, type ChatMessage } from '@/lib/ai/agent'
import type { ProposedAction } from '@/lib/ai/tools'
import { getTransaction } from '@/lib/rpc'
import { usd } from '@/lib/format'

const STARTERS = [
  ['My earnings', 'What did my positions earn so far?'],
  ['Range width', 'What range width should I use for a week in cbBTC/USDC?'],
  ['Range risk', 'Which of my positions are closest to leaving their range?'],
]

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
  const prompt =
    params.prompt ?? (params.position ? `Is my position ${params.position} close to leaving its range?` : '')
  const [mode, setMode] = useState<'private' | 'standard' | null>(null)
  useEffect(() => {
    let active = true
    AsyncStorage.getItem('ylp:ai:mode')
      .then((v) => {
        if (active) setMode(v === 'private' ? 'private' : 'standard')
      })
      .catch(() => {
        if (active) setMode('private')
      })
    return () => {
      active = false
    }
  }, [])
  if (!mode) return <Loading />
  return (
    <Conversation
      key={JSON.stringify([owner, prompt, mode])}
      owner={owner}
      prompt={prompt}
      mode={mode}
      onSwitch={(next) => {
        setMode(next)
        void AsyncStorage.setItem('ylp:ai:mode', next).catch(() => {})
      }}
    />
  )
}

type Mode = 'private' | 'standard'
function Conversation({
  owner,
  prompt,
  mode,
  onSwitch,
}: {
  owner?: string
  prompt: string
  mode: Mode
  onSwitch: (mode: Mode) => void
}) {
  const wallet = useSeekerWallet()
  const tokenKey = `ylp:ai:session:v2:${AppConfig.apiBase}:${owner}`
  const [token, setToken] = useState<string | null>(null)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [msgs, setMsgs] = useState<UiMsg[]>([])
  const [text, setText] = useState(prompt)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<unknown>(null)
  const history = useRef<ChatMessage[]>(newHistory())
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const [statusAttempt, setStatusAttempt] = useState(0)
  const [verified, setVerified] = useState<{ key: string; until: number } | null>(null)
  const [verificationError, setVerificationError] = useState<Error | null>(null)
  const acceptKey = useCallback((key: string) => setVerified({ key, until: Date.now() + 10 * 60_000 }), [])
  useEffect(() => {
    if (!verified) return
    const timer = setTimeout(() => setVerified(null), Math.max(0, verified.until - Date.now()))
    return () => clearTimeout(timer)
  }, [verified])

  useEffect(() => {
    if (!owner) return
    let active = true
    AsyncStorage.getItem(tokenKey)
      .then((raw) => {
        if (!raw) return
        const t = JSON.parse(raw) as { token: string; expiresAt: number; wallet: string }
        if (active && t.expiresAt > Date.now() && t.wallet === owner) setToken(t.token)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [owner, tokenKey])

  useEffect(() => {
    if (!token) return
    let active = true
    aiStatus(token)
      .then((value) => {
        if (active) setStatus(value)
      })
      .catch((e) => {
        if (!active) return
        if (e?.status === 401) setToken(null)
        setError(e)
      })
    return () => {
      active = false
    }
  }, [token, statusAttempt])

  async function connect() {
    setBusy(true)
    setError(null)
    try {
      await wallet.connect({ anyWallet: true })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  async function doSignIn() {
    setBusy(true)
    setError(null)
    try {
      const r = await signIn(owner!, (m) => wallet.signMessages(m))
      await AsyncStorage.setItem(tokenKey, JSON.stringify({ ...r, wallet: owner }))
      setToken(r.token)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  async function send(q: string) {
    if (!owner || !token || !status?.provider.configured || !status.allowance.allowed || busy || !q.trim()) return
    if (mode === 'private' && (!verified || Date.now() >= verified.until)) {
      setVerified(null)
      return
    }
    setBusy(true)
    setError(null)
    setMsgs((m) => [...m, { role: 'user', text: q }])
    setText('')
    try {
      const turnHistory = [...history.current]
      const r = await runTurn({
        history: turnHistory,
        userText: q,
        model: status.provider.model ?? '',
        chat: async (body) => {
          if (mode === 'private' && (!verified || Date.now() >= verified.until))
            throw new Error('Model verification expired. Please retry.')
          const out = mode === 'private' ? await privateChat(token, body, verified!.key) : await aiChat(token, body)
          setStatus((st) => (st ? { ...st, allowance: { ...st.allowance, ...out.allowance } } : st))
          return out
        },
        tools: { api, owner, getTransaction: (sig) => getTransaction(sig) },
        onStatus: setProgress,
      })
      history.current = turnHistory
      setMsgs((m) => [...m, { role: 'assistant', text: r.text, actions: r.actions, tools: r.toolsUsed }])
    } catch (e) {
      setMsgs((m) => m.slice(0, -1))
      setText(q)
      if ((e as { status?: number })?.status === 401) {
        setToken(null)
        setStatus(null)
      }
      setError(e)
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  const a = status?.allowance
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={[s.scroll, { paddingBottom: 20 }]}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (msgs.length) scroll.current?.scrollToEnd({ animated: true })
        }}
      >
        <View style={{ alignItems: 'flex-start', gap: 8 }}>
          {msgs.length === 0 ? <Text style={s.h1}>Ask about your liquidity</Text> : null}
          <Pill
            text={
              mode === 'standard'
                ? 'Standard mode · No end-to-end encryption'
                : verified
                  ? 'Private · Model attestation verified'
                  : 'Private mode'
            }
            tone={verified ? 'gain' : 'neutral'}
          />
          <Text style={s.small}>
            {mode === 'standard'
              ? 'Yield AI forwards your messages to the AI provider. Both can read them.'
              : 'Chat content is encrypted on your phone for the verified NEAR model. Wallet sign-in and position lookups remain visible to Yield AI.'}
          </Text>
          {!busy && (status?.provider.kind === 'near' || mode === 'private') ? (
            <Chip
              label={mode === 'private' ? 'Start a standard chat' : 'Start a private chat'}
              onPress={() => onSwitch(mode === 'private' ? 'standard' : 'private')}
            />
          ) : null}
        </View>
        {mode === 'private' &&
          status?.provider.configured &&
          !verified &&
          (status.provider.kind !== 'near' || !status.provider.model ? (
            <Text style={s.muted}>Private mode requires a NEAR model.</Text>
          ) : verificationError ? (
            <ErrorBox error={verificationError} onRetry={() => setVerificationError(null)} />
          ) : (
            <>
              <Loading label="Verifying the NEAR model on this phone…" />
              <NearVerifier model={status.provider.model} onKey={acceptKey} onError={setVerificationError} />
            </>
          ))}

        {!owner ? (
          <Card>
            <Text style={s.text}>Connect a wallet to ask about its positions and fees.</Text>
            <Button title="Choose wallet" busy={busy} onPress={connect} />
          </Card>
        ) : !token ? (
          <Card>
            <Text style={s.text}>Sign a free message in your wallet to start chatting.</Text>
            <Button title="Sign in with wallet" busy={busy} onPress={doSignIn} />
          </Card>
        ) : !status && !error ? (
          <Loading label="Checking your AI allowance…" />
        ) : null}

        {status && !status.provider.configured ? (
          <Card>
            <Text style={[s.text, { color: colors.warn }]}>The AI provider is not configured on this server yet.</Text>
          </Card>
        ) : null}

        {msgs.length === 0 && status?.provider.configured ? (
          <View style={s.rowWrap}>
            {STARTERS.map(([label, q]) => (
              <Chip key={label} label={label} selected={text === q} onPress={() => setText(q)} />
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
        {error ? (
          <ErrorBox
            error={error}
            onRetry={
              token && !status
                ? () => {
                    setError(null)
                    setStatusAttempt((n) => n + 1)
                  }
                : undefined
            }
          />
        ) : null}

        {a ? (
          <Spoiler title={`Free requests left: ${Math.max(0, a.freePerDay - a.usedToday)}/${a.freePerDay}`}>
            <Text style={s.small}>
              Fee credits left: {Math.max(0, a.feeCredits - a.feeCreditsUsed)} · Yield AI fees paid:{' '}
              {usd(a.feesPaidUsd)} across {a.feeTxCount} claims.
            </Text>
            {AppConfig.feeRecipient ? null : <Text style={s.small}>This build cannot earn fee credits.</Text>}
          </Spoiler>
        ) : null}
      </ScrollView>
      {owner ? (
        <SafeAreaView
          edges={['bottom']}
          style={{ paddingHorizontal: 20, paddingVertical: 8, gap: 8, borderTopWidth: 1, borderColor: colors.border }}
        >
          <TextInput
            style={[s.input, { minHeight: 76, maxHeight: 128, textAlignVertical: 'top' }]}
            editable={!busy}
            maxLength={4000}
            placeholder="Ask about your positions, a pool or a token…"
            placeholderTextColor={colors.muted}
            value={text}
            onChangeText={setText}
            multiline
            accessibilityLabel="Message to the assistant"
          />
          {token ? (
            <Button
              title="Send"
              busy={busy}
              disabled={
                !text.trim() ||
                !status?.provider.configured ||
                a?.allowed === false ||
                (mode === 'private' && !verified)
              }
              onPress={() => send(text)}
            />
          ) : null}
        </SafeAreaView>
      ) : null}
    </KeyboardAvoidingView>
  )
}
