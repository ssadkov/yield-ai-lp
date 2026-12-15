import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, Card, ErrorBox, Loading, Pill, Spoiler } from '@/components/ui'
import { MarkdownText } from '@/components/markdown-text'
import { colors, F, s } from '@/constants/theme'
import { AppConfig } from '@/constants/app-config'
import { api } from '@/lib/api'
import { aiChat, aiStatus, signIn, type AiStatus } from '@/lib/ai/client'
import { NearVerifier } from '@/components/near-verifier'
import { privateChat } from '@/lib/ai/private-chat'
import { newHistory, runTurn, type ChatMessage } from '@/lib/ai/agent'
import type { ProposedAction } from '@/lib/ai/tools'
import { readOpening } from '@/lib/read-opening'
import { getTransaction } from '@/lib/rpc'
import { usd } from '@/lib/format'

const STARTERS = [
  [
    'Compare the four pools',
    'Compare the four featured pools for $1,000 in USDC. Show estimated daily fees and the main risk for each.',
  ],
  ['Start with USDC only', 'How does entering with USDC work? Which costs and price risks should I expect?'],
  [
    'Explain my earnings',
    'Summarize my positions. Separate opening deposits, current value, unclaimed fees and the risks to future fees.',
  ],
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
    if (a.action === 'open' && a.pool)
      router.push({
        pathname: '/plan/[address]',
        params: {
          address: a.pool,
          ...(a.amountUsd ? { budget: String(a.amountUsd) } : {}),
          ...(a.widthPct ? { width: String(a.widthPct) } : a.targetDays ? { target: String(a.targetDays) } : {}),
        },
      })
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
  const params = useLocalSearchParams<{ position?: string; prompt?: string; budget?: string }>()
  const prompt =
    params.prompt ??
    (params.position
      ? `Explain the deposit, value, unclaimed fees and range risk for my position ${params.position}. What should I watch next?`
      : '')
  const [drafts, setDrafts] = useState<Partial<Record<Mode, string>>>({})
  const budget = [100, 1000, 10000].includes(Number(params.budget)) ? Number(params.budget) : 1000
  const [mode, setMode] = useState<'private' | 'standard' | null>(null)
  useEffect(() => {
    let active = true
    AsyncStorage.getItem('ylp:ai:mode')
      .then((v) => {
        if (active) setMode(v === 'standard' ? 'standard' : 'private')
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
      draft={drafts[mode] ?? prompt}
      setDraft={(value) => setDrafts((curr) => ({ ...curr, [mode]: value }))}
      budget={budget}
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
  draft: text,
  setDraft: setText,
  budget,
  mode,
  onSwitch,
}: {
  owner?: string
  budget: number
  draft: string
  setDraft: (value: string) => void
  mode: Mode
  onSwitch: (mode: Mode) => void
}) {
  const wallet = useSeekerWallet()
  const tokenKey = `ylp:ai:session:v2:${AppConfig.apiBase}:${owner}`
  const [token, setToken] = useState<string | null>(null)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [msgs, setMsgs] = useState<UiMsg[]>([])
  const [focused, setFocused] = useState(false)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  // In edge-to-edge Android windows adjustResize can leave the footer behind the IME.
  // Measure the visible overlap instead of adding the keyboard height twice on resized windows.
  const frame = useRef<ComponentRef<typeof View>>(null)
  const [overlap, setOverlap] = useState(0)
  const measure = useCallback(() => {
    if (Platform.OS !== 'android') return
    const top = Keyboard.metrics()?.screenY
    if (top == null) {
      setOverlap(0)
      return
    }
    frame.current?.measureInWindow((_x, y, _width, height) => {
      if (Keyboard.isVisible()) setOverlap(Math.max(0, Math.round(y + height - top)))
    })
  }, [])
  useEffect(() => {
    if (Platform.OS !== 'android') return
    const show = Keyboard.addListener('keyboardDidShow', measure)
    const hide = Keyboard.addListener('keyboardDidHide', () => setOverlap(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [measure])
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
    Keyboard.dismiss()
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
        tools: { api, owner, openingFor: (p) => readOpening(owner, p), getTransaction: (sig) => getTransaction(sig) },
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
  const canSend =
    !!token &&
    !!status?.provider.configured &&
    !!a?.allowed &&
    !busy &&
    (mode === 'standard' || !!verified) &&
    !!text.trim()
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ flex: 1, paddingBottom: overlap }} collapsable={false} ref={frame} onLayout={measure}>
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          contentContainerStyle={[s.scroll, { paddingBottom: 16, paddingTop: 8 }]}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            if (msgs.length) scroll.current?.scrollToEnd({ animated: true })
          }}
        >
          <View style={{ alignItems: 'flex-start', gap: 8 }}>
            <View style={[s.row, { width: '100%', flexWrap: 'wrap', gap: 8 }]}>
              <View
                style={{
                  flexDirection: 'row',
                  backgroundColor: colors.card,
                  borderRadius: 12,
                  padding: 3,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                {(['private', 'standard'] as const).map((m) => {
                  const active = mode === m
                  const label = m === 'private' ? 'Private' : 'Standard'
                  return (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      accessibilityState={{ selected: active, disabled: busy }}
                      disabled={busy}
                      onPress={() => {
                        if (!active && !busy) onSwitch(m)
                      }}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 7,
                        borderRadius: 9,
                        backgroundColor: active ? colors.navy : 'transparent',
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: active ? F[700] : F[600],
                          fontSize: 13,
                          color: active ? '#FFFFFF' : colors.navy,
                        }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
              <Pill
                text={
                  mode === 'standard'
                    ? 'Standard chat'
                    : verified
                      ? 'Private · Model attestation verified'
                      : 'Private · Verifying…'
                }
                tone={mode === 'private' && verified ? 'gain' : 'neutral'}
              />
            </View>
            <Text style={s.small}>
              {mode === 'standard'
                ? 'Yield AI and the provider can read this chat.'
                : 'Messages are encrypted for the verified NEAR model. Yield AI sees sign-in and position lookups.'}
            </Text>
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

          {token && !status && !error ? <Loading label="Checking your AI allowance…" /> : null}

          {status && !status.provider.configured ? (
            <Card>
              <Text style={[s.text, { color: colors.warn }]}>
                The AI provider is not configured on this server yet.
              </Text>
            </Card>
          ) : null}

          {msgs.length === 0 ? (
            <View style={{ gap: 9 }}>
              <Text style={[s.h1, { fontSize: 23, marginBottom: 2 }]}>What would you like to know?</Text>
              {STARTERS.map(([label, q]) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint="Fill the message field for review"
                  key={label}
                  onPress={() => {
                    setText(q.replace('1,000', budget.toLocaleString('en-US')))
                    input.current?.focus()
                  }}
                  disabled={busy}
                  style={({ pressed }) => [
                    s.row,
                    {
                      paddingHorizontal: 14,
                      paddingVertical: 12,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: pressed ? colors.accentSoft : colors.card,
                      minHeight: 50,
                    },
                  ]}
                >
                  <Text style={{ color: colors.navy, fontFamily: F[600], fontSize: 15, flex: 1 }}>{label}</Text>
                  <Text style={[s.small, { color: colors.accent, fontFamily: F[700] }]}>Use</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {msgs.map((m, i) => (
            <View key={i} style={{ gap: 6, alignItems: m.role === 'user' ? 'flex-end' : 'stretch' }}>
              <View
                style={[
                  s.card,
                  {
                    backgroundColor: m.role === 'user' ? colors.accentSoft : colors.bg,
                    maxWidth: m.role === 'user' ? '92%' : '100%',
                    borderWidth: m.role === 'user' ? 1 : 0,
                    padding: m.role === 'user' ? 14 : 2,
                  },
                ]}
              >
                {m.role === 'assistant' ? (
                  <>
                    <Text style={{ color: colors.accent, fontFamily: F[700], fontSize: 14 }}>Yield AI</Text>
                    <MarkdownText text={m.text} />
                  </>
                ) : (
                  <Text style={[s.text, { color: colors.text, lineHeight: 24 }]} selectable>
                    {m.text}
                  </Text>
                )}
                {m.tools?.length ? (
                  <Spoiler title="Data used">
                    <Text style={s.small}>
                      {Array.from(new Set(m.tools))
                        .map((t) => t.replace(/_/g, ' '))
                        .join(' · ')}
                    </Text>
                  </Spoiler>
                ) : null}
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
        <SafeAreaView
          edges={overlap ? [] : ['bottom']}
          style={{
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 16,
            paddingVertical: 12,
            gap: 8,
          }}
        >
          <View style={s.row}>
            <Text style={{ fontFamily: F[700], color: colors.navy, fontSize: 14 }}>Your question</Text>
            <Text style={s.small}>
              {mode === 'private' ? (verified ? 'Private · verified' : 'Private · pending') : 'Standard chat'}
            </Text>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              gap: 6,
              backgroundColor: colors.bg,
              borderRadius: 17,
              padding: 6,
              borderWidth: focused ? 2 : 1.5,
              borderColor: focused ? colors.accent : '#739ACC',
            }}
          >
            <TextInput
              ref={input}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              style={{
                flex: 1,
                minHeight: 50,
                maxHeight: 118,
                paddingHorizontal: 9,
                paddingVertical: 12,
                color: colors.text,
                fontSize: 16,
                fontFamily: F[500],
                textAlignVertical: 'center',
              }}
              editable={!busy}
              maxLength={4000}
              placeholder="Ask about fees or risk…"
              placeholderTextColor={colors.muted}
              value={text}
              onChangeText={setText}
              multiline
              accessibilityLabel="Message to the assistant"
            />
            {token ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send question"
                accessibilityState={{ disabled: !canSend, busy }}
                disabled={!canSend}
                onPress={() => send(text)}
                style={{
                  borderRadius: 12,
                  minHeight: 48,
                  paddingHorizontal: 15,
                  backgroundColor: canSend ? colors.accent : colors.cardAlt,
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: canSend ? '#fff' : colors.muted, fontSize: 15, fontFamily: F[700] }}>
                  {busy ? 'Wait…' : 'Send'}
                </Text>
              </Pressable>
            ) : null}
          </View>
          {!token ? (
            <>
              <Text style={s.small}>
                {owner
                  ? 'Sign a free message to chat. No transaction.'
                  : 'Draft a question now. Connect and sign in to send it.'}
              </Text>
              <Button
                size="medium"
                title={owner ? 'Sign in with wallet' : 'Connect wallet'}
                busy={busy}
                onPress={owner ? doSignIn : connect}
              />
            </>
          ) : null}
          {a && !a.allowed ? (
            <Text style={[s.small, { color: colors.warn }]}>No AI requests left. Check your allowance above.</Text>
          ) : null}
        </SafeAreaView>
      </View>
    </KeyboardAvoidingView>
  )
}
