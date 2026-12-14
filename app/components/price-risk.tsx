import { Text, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { priceRisk } from '@/lib/opportunities'
import { colors, F, s } from '@/constants/theme'

export function PriceRisk({ address, detail = false }: { address: string; detail?: boolean }) {
  const q = useQuery({
    queryKey: ['risk7d', address],
    queryFn: () => api.volatility(address, 'hour', '7d'),
    staleTime: 15 * 60_000,
    retry: 1,
  })
  const sigma = q.data?.volatility.sigmaDaily
  const level = priceRisk(sigma)
  const fg =
    level === 'High' ? colors.danger : level === 'Medium' ? '#8A5006' : level === 'Lower' ? colors.accent : colors.muted
  const bg =
    level === 'High'
      ? colors.dangerSoft
      : level === 'Medium'
        ? '#FFF3D9'
        : level === 'Lower'
          ? colors.accentSoft
          : colors.cardAlt
  return (
    <View style={{ gap: 6, alignItems: 'flex-start' }}>
      <View style={{ backgroundColor: bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 }}>
        <Text style={{ color: fg, fontFamily: F[600], fontSize: 12 }}>
          {level ? level + ' price risk' : q.isLoading ? 'Checking risk…' : 'Risk unavailable'}
        </Text>
      </View>
      {detail && level && sigma != null ? (
        <Text style={s.small}>
          {(sigma * 100).toFixed(2)}% daily volatility over 7 days. This measures price swings only. Token, issuer and
          liquidity risks are separate.
        </Text>
      ) : null}
    </View>
  )
}
