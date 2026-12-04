import { Text, View } from 'react-native'
import { colors, s } from '@/constants/theme'
import { price } from '@/lib/format'
import type { PositionView } from '@/lib/types'

export function statusColor(p: PositionView) {
  if (p.status !== 'in-range') return colors.danger
  return p.edge.nearEdge ? colors.warn : colors.accent
}

export function statusText(p: PositionView) {
  if (p.status === 'below-range') return 'Below range'
  if (p.status === 'above-range') return 'Above range'
  return p.edge.nearEdge ? 'Near edge' : 'In range'
}

/** A bar showing where the price sits inside the range. */
export function RangeBar({ p }: { p: PositionView }) {
  const w = Math.log(p.upperPrice / p.lowerPrice)
  const x = Math.max(0, Math.min(1, Math.log(p.price / p.lowerPrice) / w))
  return (
    <View
      accessible
      accessibilityLabel={`Price ${price(p.price)}, range ${price(p.lowerPrice)} to ${price(p.upperPrice)}`}
    >
      <View
        style={{
          height: 10,
          backgroundColor: colors.cardAlt,
          borderRadius: 5,
          overflow: 'hidden',
          borderWidth: 1,
          borderColor: colors.border,
        }}
      >
        <View
          style={{
            position: 'absolute',
            left: `${x * 100}%`,
            width: 3,
            marginLeft: -1,
            top: 0,
            bottom: 0,
            backgroundColor: statusColor(p),
          }}
        />
      </View>
      <View style={s.row}>
        <Text style={s.small}>{price(p.lowerPrice)}</Text>
        <Text style={s.small}>now {price(p.price)}</Text>
        <Text style={s.small}>{price(p.upperPrice)}</Text>
      </View>
    </View>
  )
}
