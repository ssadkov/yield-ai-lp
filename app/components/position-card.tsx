import { Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import { BigNumber, Button, Pill, TokenPair } from '@/components/ui'
import { RangeBar, statusText } from '@/components/position-ui'
import { colors, F, s, shadow } from '@/constants/theme'
import { startAction } from '@/lib/position-actions'
import { usd } from '@/lib/format'
import { feeText } from '@/lib/opportunities'
import type { PositionView } from '@/lib/types'
export function PositionCard({ p, logos }: { p: PositionView; logos: Map<string, string | null | undefined> }) {
  const fees = p.fees.valueUsd
  const tone = p.status !== 'in-range' ? 'danger' : p.edge.nearEdge ? 'warn' : 'gain'
  return (
    <View style={[s.card, { backgroundColor: colors.bg, gap: 14 }, shadow.card]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${p.label}, ${statusText(p)}, worth ${usd(p.valueUsd)}, unclaimed fees ${feeText(fees)}, ${p.riskLine}`}
        onPress={() => router.push(`/position/${p.positionMint}`)}
        style={{ gap: 14 }}
      >
        <View style={s.row}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <TokenPair
              a={{ uri: logos.get(p.tokenA.mint), symbol: p.tokenA.symbol }}
              b={{ uri: logos.get(p.tokenB.mint), symbol: p.tokenB.symbol }}
              size={36}
            />
            <Text style={[s.h2, { flexShrink: 1 }]} adjustsFontSizeToFit numberOfLines={1}>
              {p.label}
            </Text>
          </View>
          <Pill text={statusText(p)} tone={tone} />
        </View>
        <View style={s.row}>
          <BigNumber value={usd(p.valueUsd)} size={34} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: F[800], fontSize: 20, color: colors.gain }}>{feeText(fees)}</Text>
            <Text style={s.small}>{p.fees.live ? 'Unclaimed fees' : 'Fees · last stored'}</Text>
          </View>
        </View>
        <RangeBar p={p} />
        <Text style={s.small}>{p.riskLine}</Text>
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button
          title={fees !== null && fees >= 0.01 ? `Claim ${usd(fees)}` : 'Claim'}
          flex
          disabled={p.fees.feeA <= 0 && p.fees.feeB <= 0}
          onPress={() => startAction(p, 'claim')}
        />
        <Button title="Manage" kind="secondary" flex onPress={() => router.push(`/position/${p.positionMint}`)} />
      </View>
    </View>
  )
}
