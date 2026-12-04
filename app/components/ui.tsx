import { ActivityIndicator, Linking, Pressable, Text, View, type ViewStyle } from 'react-native'
import { type PropsWithChildren } from 'react'
import { colors, s } from '@/constants/theme'
import type { Attribution, GuardCheck, Source } from '@/lib/types'
import { ApiRequestError } from '@/lib/api'

export function Card({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  return <View style={[s.card, style]}>{children}</View>
}

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  accessibilityHint,
}: {
  title: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'danger'
  disabled?: boolean
  busy?: boolean
  accessibilityHint?: string
}) {
  const bg = kind === 'primary' ? colors.accent : kind === 'danger' ? colors.danger : colors.cardAlt
  const fg = kind === 'primary' ? colors.accentText : colors.text
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: bg,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        borderRadius: 10,
        paddingVertical: 12,
        paddingHorizontal: 16,
        alignItems: 'center',
        borderWidth: kind === 'secondary' ? 1 : 0,
        borderColor: colors.border,
        minHeight: 48,
        justifyContent: 'center',
      })}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={{ color: fg, fontWeight: '700', fontSize: 15 }}>{title}</Text>
      )}
    </Pressable>
  )
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={{
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 999,
        minHeight: 40,
        justifyContent: 'center',
        backgroundColor: selected ? colors.accent : colors.cardAlt,
        borderWidth: 1,
        borderColor: selected ? colors.accent : colors.border,
      }}
    >
      <Text style={{ color: selected ? colors.accentText : colors.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )
}

export function KV({ k, v, hint }: { k: string; v: string; hint?: string }) {
  return (
    <View style={s.row} accessible accessibilityLabel={`${k}: ${v}${hint ? `, ${hint}` : ''}`}>
      <Text style={s.muted}>{k}</Text>
      <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
        <Text style={[s.text, { fontWeight: '600', textAlign: 'right' }]}>{v}</Text>
        {hint ? <Text style={s.small}>{hint}</Text> : null}
      </View>
    </View>
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={{ padding: 24, alignItems: 'center', gap: 8 }} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.accent} />
      <Text style={s.muted}>{label}</Text>
    </View>
  )
}

export function errorText(e: unknown): string {
  if (e instanceof ApiRequestError) {
    const b = e.body
    if (b.coingecko?.reason === 'needs-plan')
      return `${b.error} (needs the CoinGecko ${b.coingecko.requiredPlan ?? 'Analyst'} plan)`
    if (b.coingecko?.reason === 'rate-limited')
      return 'CoinGecko is rate-limiting requests right now. Try again in a minute.'
    if (b.issues?.length) return `${b.error}: ${b.issues.map((i) => `${i.path} ${i.message}`).join('; ')}`
    return b.error
  }
  return e instanceof Error ? e.message : 'Something went wrong.'
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <Card style={{ borderColor: colors.danger }}>
      <Text style={[s.text, { color: colors.danger, fontWeight: '700' }]} accessibilityRole="alert">
        {errorText(error)}
      </Text>
      {onRetry ? <Button title="Try again" kind="secondary" onPress={onRetry} /> : null}
    </Card>
  )
}

export function Empty({ text }: { text: string }) {
  return (
    <Card>
      <Text style={s.muted}>{text}</Text>
    </Card>
  )
}

/** "Data by CoinGecko" with a link, next to the data it covers (CoinGecko attribution guide). */
export function CoinGeckoAttribution({ attribution }: { attribution?: Attribution }) {
  const a = attribution ?? { text: 'Data by CoinGecko', url: 'https://www.coingecko.com/en/api' }
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={a.text} onPress={() => Linking.openURL(a.url)}>
      <Text style={[s.small, { color: colors.info }]}>{a.text}</Text>
    </Pressable>
  )
}

function sourceName(kind: string): string {
  switch (kind) {
    case 'coingecko':
      return 'CoinGecko'
    case 'onchain':
      return 'On-chain'
    case 'orca-api':
      return 'Orca API (cross-check)'
    case 'fixture':
      return 'Fixture data'
    default:
      return 'Estimate'
  }
}

export function Sources({ sources, asOf }: { sources: Source[]; asOf?: string }) {
  const labels = Array.from(new Set(sources.map((x) => sourceName(x.kind))))
  return (
    <Text style={s.small}>
      Sources: {labels.join(' · ')}
      {asOf ? ` · ${new Date(asOf).toLocaleTimeString()}` : ''}
      {sources.some((x) => x.fixture) ? ' · FIXTURE DATA' : ''}
    </Text>
  )
}

const levelColor = { pass: colors.accent, warn: colors.warn, block: colors.danger, unknown: colors.muted }
const levelIcon = { pass: '✓', warn: '!', block: '✕', unknown: '?' }

export function Checks({ checks }: { checks: GuardCheck[] }) {
  return (
    <View style={{ gap: 6 }}>
      {checks.map((c) => (
        <View
          key={`${c.id}-${c.text}`}
          style={{ flexDirection: 'row', gap: 8 }}
          accessible
          accessibilityLabel={`${c.level}: ${c.text}`}
        >
          <Text style={{ color: levelColor[c.level], fontWeight: '800', width: 14 }}>{levelIcon[c.level]}</Text>
          <Text style={[s.text, { flex: 1, fontSize: 14 }]}>
            {c.text}{' '}
            <Text style={s.small}>
              ({c.source === 'coingecko' ? 'CoinGecko' : c.source === 'onchain' ? 'on-chain' : c.source})
            </Text>
          </Text>
        </View>
      ))}
    </View>
  )
}

export function Verdict({ verdict }: { verdict: 'ok' | 'warn' | 'blocked' }) {
  const c = verdict === 'ok' ? colors.accent : verdict === 'warn' ? colors.warn : colors.danger
  const t =
    verdict === 'ok'
      ? 'Pool guard: passed'
      : verdict === 'warn'
        ? 'Pool guard: passed with warnings'
        : 'Pool guard: blocked'
  return <Text style={{ color: c, fontWeight: '700' }}>{t}</Text>
}
