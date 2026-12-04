import { StyleSheet } from 'react-native'

export const colors = {
  bg: '#0e1116',
  card: '#171b22',
  cardAlt: '#1e232c',
  border: '#2a303b',
  text: '#e8ebf0',
  muted: '#9aa3b2',
  accent: '#4cc38a',
  accentText: '#06140d',
  warn: '#f0b429',
  danger: '#ef5350',
  info: '#64b5f6',
  band: 'rgba(76,195,138,0.18)',
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 16, gap: 12, paddingBottom: 48 },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  h1: { color: colors.text, fontSize: 22, fontWeight: '700' },
  h2: { color: colors.text, fontSize: 17, fontWeight: '700' },
  text: { color: colors.text, fontSize: 15 },
  muted: { color: colors.muted, fontSize: 13 },
  small: { color: colors.muted, fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  mono: { color: colors.text, fontFamily: 'monospace', fontSize: 12 },
  input: {
    backgroundColor: colors.cardAlt,
    color: colors.text,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
})
