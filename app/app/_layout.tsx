import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { colors } from '@/constants/theme'
import { NotificationRouter } from '@/components/notification-router'

export default function RootLayout() {
  return (
    <AppProviders>
      <NotificationRouter />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.card },
          headerTintColor: colors.text,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Yield AI LP' }} />
        <Stack.Screen name="pool/[address]" options={{ title: 'Pool' }} />
        <Stack.Screen name="plan/[address]" options={{ title: 'Plan a range' }} />
        <Stack.Screen name="review" options={{ title: 'Review & sign' }} />
        <Stack.Screen name="positions" options={{ title: 'Your positions' }} />
        <Stack.Screen name="position/[mint]" options={{ title: 'Position' }} />
        <Stack.Screen name="alerts" options={{ title: 'Alerts' }} />
        <Stack.Screen name="assistant" options={{ title: 'AI assistant' }} />
        <Stack.Screen name="about" options={{ title: 'About' }} />
      </Stack>
      <StatusBar style="light" />
    </AppProviders>
  )
}
