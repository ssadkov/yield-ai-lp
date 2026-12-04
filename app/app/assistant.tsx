import { Text, View } from 'react-native'
import { s } from '@/constants/theme'

export default function Assistant() {
  return (
    <View style={[s.screen, { padding: 16 }]}>
      <Text style={s.text}>The AI assistant is coming in the next build.</Text>
    </View>
  )
}
