import { ActivityIndicator, Linking, Pressable, Text, View, type ViewStyle } from 'react-native'
import { useState, type PropsWithChildren, type ReactNode } from 'react'
import { Image } from 'expo-image'
import { colors, F, s, shadow } from '@/constants/theme'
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
  size = 'large',
  flex,
}: {
  title: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost'
  disabled?: boolean
  busy?: boolean
  accessibilityHint?: string
  size?: 'large' | 'medium'
  /** Share a row with other buttons equally. */
  flex?: boolean
}) {
  const bg =
    kind === 'primary'
      ? colors.accent
      : kind === 'danger'
        ? colors.dangerSoft
        : kind === 'ghost'
          ? 'transparent'
          : colors.accentSoft
  const fg = kind === 'primary' ? colors.accentText : kind === 'danger' ? colors.danger : colors.accent
  const large = size === 'large'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        {
          backgroundColor: disabled ? colors.cardAlt : bg,
          transform: [{ scale: pressed ? 0.98 : 1 }],
          borderRadius: large ? 18 : 14,
          paddingVertical: large ? 16 : 11,
          paddingHorizontal: 18,
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: large ? 58 : 46,
          ...(flex ? { flex: 1 } : null),
        },
        kind === 'primary' && !disabled ? shadow.cta : null,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text
          style={{
            color: disabled ? colors.muted : fg,
            textAlign: 'center',
            fontFamily: F[700],
            fontSize: large ? 18 : 16,
          }}
        >
          {title}
        </Text>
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
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 999,
        minHeight: 44,
        justifyContent: 'center',
        backgroundColor: selected ? colors.text : colors.bg,
        borderWidth: 1,
        borderColor: selected ? colors.text : colors.border,
      }}
    >
      <Text style={{ color: selected ? '#FFFFFF' : colors.text, fontFamily: F[600], fontSize: 15 }}>{label}</Text>
    </Pressable>
  )
}

export function KV({ k, v, hint }: { k: string; v: string; hint?: string }) {
  return (
    <View style={s.row} accessible accessibilityLabel={`${k}: ${v}${hint ? `, ${hint}` : ''}`}>
      <Text style={[s.muted, { flexShrink: 1 }]}>{k}</Text>
      <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
        <Text style={[s.text, { fontFamily: F[600], color: colors.text, textAlign: 'right' }]}>{v}</Text>
        {hint ? <Text style={[s.small, { textAlign: 'right' }]}>{hint}</Text> : null}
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
    <Card style={{ borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft }}>
      <Text style={[s.text, { color: colors.danger, fontFamily: F[600] }]} accessibilityRole="alert">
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

const levelColor = { pass: colors.gain, warn: colors.warn, block: colors.danger, unknown: colors.muted }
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
          <Text style={{ color: levelColor[c.level], fontFamily: F[800], width: 14 }}>{levelIcon[c.level]}</Text>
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
  const c = verdict === 'ok' ? colors.gain : verdict === 'warn' ? colors.warn : colors.danger
  const t =
    verdict === 'ok'
      ? 'Pool guard: passed'
      : verdict === 'warn'
        ? 'Pool guard: passed with warnings'
        : 'Pool guard: blocked'
  return <Text style={{ color: c, fontFamily: F[700], fontSize: 16 }}>{t}</Text>
}

/** Details hidden by default: the screen shows the big number and the action, the rest is one tap away. */
export function Spoiler({
  title = 'Details',
  children,
  initiallyOpen = false,
}: PropsWithChildren<{ title?: string; initiallyOpen?: boolean }>) {
  const [open, setOpen] = useState(initiallyOpen)
  return (
    <View style={{ gap: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        onPress={() => setOpen((v) => !v)}
        hitSlop={8}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}
      >
        <Text style={{ color: colors.text2, fontFamily: F[600], fontSize: 15, flexShrink: 1 }}>{title}</Text>
        <Text style={{ color: colors.muted, fontFamily: F[600], fontSize: 15 }}>{open ? 'Hide ▴' : 'Show ▾'}</Text>
      </Pressable>
      {open ? <View style={{ gap: 10 }}>{children}</View> : null}
    </View>
  )
}

/** Big money/percent figure: whole part large, the tail (cents, " %") smaller. */
export function BigNumber({
  value,
  tail,
  size = 56,
  color = colors.text,
  label,
}: {
  value: string
  tail?: string
  size?: number
  color?: string
  label?: string
}) {
  return (
    <View
      accessible
      accessibilityLabel={label ?? `${value}${tail ?? ''}`}
      style={{ flexDirection: 'row', alignItems: 'baseline' }}
    >
      <Text
        style={{ color, fontFamily: F[800], fontSize: size, letterSpacing: -size * 0.045, lineHeight: size * 1.12 }}
      >
        {value}
      </Text>
      {tail ? (
        <Text style={{ color, fontFamily: F[800], fontSize: Math.round(size * 0.6), letterSpacing: -size * 0.03 }}>
          {tail}
        </Text>
      ) : null}
    </View>
  )
}

/**
 * CoinGecko returns logos on coin-images.coingecko.com, which does not answer from every network
 * (no response from Kazakhstan, 2026-12-11); the same paths are served by assets.coingecko.com.
 */
export function logoUrl(uri?: string | null): string | null {
  return uri ? uri.replace('https://coin-images.coingecko.com/', 'https://assets.coingecko.com/') : null
}

function Coin({ uri, symbol, size }: { uri?: string | null; symbol?: string; size: number }) {
  const src = logoUrl(uri)
  return src ? (
    <Image
      source={{ uri: src }}
      style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: colors.bg }}
      contentFit="cover"
      accessibilityIgnoresInvertColors
    />
  ) : (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.cardAlt,
        borderWidth: 2,
        borderColor: colors.bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontFamily: F[700], fontSize: size * 0.32, color: colors.text2 }}>
        {(symbol ?? '?').slice(0, 3)}
      </Text>
    </View>
  )
}

/** Two overlapping token logos. */
export function TokenPair({
  a,
  b,
  size = 40,
}: {
  a: { uri?: string | null; symbol?: string }
  b: { uri?: string | null; symbol?: string }
  size?: number
}) {
  return (
    <View style={{ flexDirection: 'row', width: size * 1.6, height: size }} accessible={false}>
      <Coin uri={a.uri} symbol={a.symbol} size={size} />
      <View style={{ marginLeft: -size * 0.4 }}>
        <Coin uri={b.uri} symbol={b.symbol} size={size} />
      </View>
    </View>
  )
}

/** Small rounded status label. */
export function Pill({
  text,
  tone = 'neutral',
}: {
  text: string
  tone?: 'gain' | 'warn' | 'danger' | 'neutral' | 'accent'
}) {
  const map = {
    gain: [colors.gainSoft, colors.gain],
    warn: [colors.warnSoft, colors.warn],
    danger: [colors.dangerSoft, colors.danger],
    accent: [colors.accentSoft, colors.accent],
    neutral: [colors.cardAlt, colors.text2],
  } as const
  const [bg, fg] = map[tone]
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
      <Text style={{ color: fg, fontFamily: F[700], fontSize: 14 }}>{text}</Text>
    </View>
  )
}

export function Label({ children }: { children: ReactNode }) {
  return (
    <Text
      style={{ color: colors.muted, fontFamily: F[600], fontSize: 13, letterSpacing: 0.4, textTransform: 'uppercase' }}
    >
      {children}
    </Text>
  )
}
