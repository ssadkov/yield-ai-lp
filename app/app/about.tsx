import { Linking, ScrollView, Text } from 'react-native'
import { Card, CoinGeckoAttribution, KV } from '@/components/ui'
import { s } from '@/constants/theme'
import { AppConfig } from '@/constants/app-config'
import { short } from '@/lib/format'

export default function About() {
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll}>
      <Card>
        <Text style={s.h1}>Yield AI LP</Text>
        <Text style={s.text}>
          Plans, opens, watches and rebalances Orca Whirlpool concentrated-liquidity positions. Positions stay in your
          wallet; the server only builds unsigned transactions, and this phone checks every transaction before your
          wallet signs it.
        </Text>
      </Card>
      <Card>
        <Text style={s.h2}>Risks</Text>
        <Text style={s.text}>
          • Concentrated liquidity is not a savings product. Below your range the position is entirely the first token
          of the pair; above it, entirely the second.
        </Text>
        <Text style={s.text}>
          • Fee estimates are estimates from CoinGecko volume and current liquidity. Fees are not profit: price moves
          can cost more than the fees earn (impermanent loss).
        </Text>
        <Text style={s.text}>• Nothing here is financial advice.</Text>
      </Card>
      <Card>
        <Text style={s.h2}>Yield AI fee</Text>
        <Text style={s.text}>
          When you claim, close or rebalance, a share of the trading fees you collect goes to Yield AI in the same
          transaction. Your deposit and Orca rewards are never touched. It pays for the AI assistant.
        </Text>
        <KV
          k="Pinned recipient"
          v={AppConfig.feeRecipient ? short(AppConfig.feeRecipient) : 'none (no fee possible in this build)'}
        />
        <KV k="Maximum share" v={`${AppConfig.feeBpsMax / 100} %`} />
        <Text style={s.small}>
          Every fee transfer carries the on-chain memo “yield-ai-lp:fee:v1”, so anyone can count fees paid from the
          chain.
        </Text>
      </Card>
      <Card>
        <Text style={s.h2}>Data</Text>
        <Text style={s.text}>
          Market data, price history, token safety and USD prices: CoinGecko API. Current pool state: the Solana chain.
          Orca API: optional cross-check only.
        </Text>
        <CoinGeckoAttribution />
        <Text
          style={s.small}
          accessibilityRole="link"
          onPress={() => Linking.openURL('https://github.com/ssadkov/yield-ai-lp')}
        >
          Source code: github.com/ssadkov/yield-ai-lp
        </Text>
      </Card>
    </ScrollView>
  )
}
