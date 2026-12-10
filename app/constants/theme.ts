import { StyleSheet } from 'react-native'

/**
 * Yield AI design tokens, the same values as the Yield AI Seeker app (yield-ai-mobile `ui/theme.ts`):
 * light surfaces, one blue call to action, green for money earned, Inter.
 * `accent` is the call to action (blue); `gain` means "good / in range / earned" (green).
 */
export const colors = {
  bg: '#FFFFFF',
  card: '#F4F7FB',
  cardAlt: '#EEF3FA',
  border: '#E4E9F0',
  text: '#12161C',
  text2: '#3E4753',
  muted: '#5E6875',
  faint: '#9AA5B4',
  accent: '#0A6CDB',
  accentSoft: '#EAF2FD',
  accentText: '#FFFFFF',
  gain: '#0B7A4B',
  gainSoft: '#E8F7EF',
  warn: '#C2410C',
  warnSoft: '#FFF3EB',
  danger: '#B91C1C',
  dangerSoft: '#FDECEC',
  info: '#0A6CDB',
  band: 'rgba(10,108,219,0.12)',
  navy: '#0B2E5E',
}

/** Inter per weight (Android needs one family per weight); loaded in app/_layout.tsx. */
export const F = {
  400: 'Inter_400Regular',
  500: 'Inter_500Medium',
  600: 'Inter_600SemiBold',
  700: 'Inter_700Bold',
  800: 'Inter_800ExtraBold',
} as const

export const shadow = {
  card: {
    shadowColor: '#12161C',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  cta: {
    shadowColor: '#0A6CDB',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
} as const

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, gap: 14, paddingBottom: 56 },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 20,
    padding: 18,
    gap: 10,
  },
  h1: { color: colors.text, fontSize: 26, fontFamily: F[800], letterSpacing: -0.6 },
  h2: { color: colors.text, fontSize: 18, fontFamily: F[700], letterSpacing: -0.2 },
  text: { color: colors.text2, fontSize: 16, fontFamily: F[400], lineHeight: 23 },
  muted: { color: colors.muted, fontSize: 14, fontFamily: F[400], lineHeight: 20 },
  small: { color: colors.muted, fontSize: 13, fontFamily: F[400], lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  mono: { color: colors.text, fontFamily: 'monospace', fontSize: 12 },
  input: {
    backgroundColor: colors.bg,
    color: colors.text,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    fontFamily: F[500],
  },
})
