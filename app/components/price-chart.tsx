import { Text, View } from 'react-native'
import { colors, s } from '@/constants/theme'
import { price as fmtPrice } from '@/lib/format'
import type { Candle } from '@/lib/types'

/**
 * Candle chart drawn with plain Views (no native chart dependency), with the planned range as a
 * band and the entry/current price as a line. Prices are token A in token B (CoinGecko OHLCV).
 */
export function PriceChart({
  candles,
  lower,
  upper,
  entry,
  height = 180,
  label,
}: {
  candles: Candle[]
  lower?: number
  upper?: number
  entry?: number
  height?: number
  label?: string
}) {
  if (candles.length < 2) return <Text style={s.muted}>Not enough price history to draw a chart.</Text>
  const lows = candles.map((c) => c.l)
  const highs = candles.map((c) => c.h)
  let min = Math.min(...lows, ...(lower ? [lower] : []))
  let max = Math.max(...highs, ...(upper ? [upper] : []))
  const pad = (max - min) * 0.05 || max * 0.01
  min -= pad
  max += pad
  const y = (p: number) => height - ((p - min) / (max - min)) * height
  const w = 100 / candles.length
  const last = candles[candles.length - 1]!
  const summary = `${label ?? 'Price chart'}: last ${fmtPrice(last.c)}, low ${fmtPrice(Math.min(...lows))}, high ${fmtPrice(Math.max(...highs))}${
    lower && upper ? `, range ${fmtPrice(lower)} to ${fmtPrice(upper)}` : ''
  }`
  return (
    <View accessible accessibilityLabel={summary}>
      <View
        style={{ height, position: 'relative', overflow: 'hidden', backgroundColor: colors.cardAlt, borderRadius: 8 }}
      >
        {lower && upper ? (
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: y(upper),
              height: Math.max(2, y(lower) - y(upper)),
              backgroundColor: colors.band,
              borderTopWidth: 1,
              borderBottomWidth: 1,
              borderColor: colors.accent,
            }}
          />
        ) : null}
        {entry ? (
          <View
            style={{ position: 'absolute', left: 0, right: 0, top: y(entry), height: 1, backgroundColor: colors.info }}
          />
        ) : null}
        {candles.map((c, i) => {
          const up = c.c >= c.o
          const top = y(Math.max(c.o, c.c))
          const bodyH = Math.max(1, Math.abs(y(c.o) - y(c.c)))
          return (
            <View
              key={c.t}
              style={{
                position: 'absolute',
                left: `${i * w}%`,
                width: `${w}%`,
                top: 0,
                bottom: 0,
                alignItems: 'center',
              }}
            >
              <View
                style={{
                  position: 'absolute',
                  top: y(c.h),
                  height: Math.max(1, y(c.l) - y(c.h)),
                  width: 1,
                  backgroundColor: colors.muted,
                }}
              />
              <View
                style={{
                  position: 'absolute',
                  top,
                  height: bodyH,
                  width: '70%',
                  backgroundColor: up ? colors.accent : colors.danger,
                }}
              />
            </View>
          )
        })}
      </View>
      <View style={s.row}>
        <Text style={s.small}>{fmtPrice(min + pad)}</Text>
        {lower && upper ? (
          <Text style={[s.small, { color: colors.accent }]}>
            range {fmtPrice(lower)} – {fmtPrice(upper)}
          </Text>
        ) : null}
        <Text style={s.small}>{fmtPrice(max - pad)}</Text>
      </View>
    </View>
  )
}
