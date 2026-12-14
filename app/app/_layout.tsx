import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/inter'
import { AppProviders } from '@/components/app-providers'
import { colors, F } from '@/constants/theme'
import { NotificationRouter } from '@/components/notification-router'

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  })
  // A font that fails to load falls back to the system font; never block the app on it.
  if (!fontsLoaded && !fontError) return null

  return (
    <AppProviders>
      <NotificationRouter />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerShadowVisible: false,
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: F[700], fontSize: 18 },
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false, title: 'Yield AI LP' }} />
        <Stack.Screen name="pool/[address]" options={{ title: 'Pool overview' }} />
        <Stack.Screen name="plan/[address]" options={{ title: 'Plan deposit' }} />
        <Stack.Screen name="review" options={{ title: 'Review & sign' }} />
        <Stack.Screen name="positions" options={{ title: 'Your positions' }} />
        <Stack.Screen name="position/[mint]" options={{ title: 'Position' }} />
        <Stack.Screen name="alerts" options={{ title: 'Alerts' }} />
        <Stack.Screen name="assistant" options={{ title: 'AI advisor' }} />
        <Stack.Screen name="about" options={{ title: 'About & risks' }} />
        <Stack.Screen name="pools" options={{ title: 'All Orca pools' }} />
      </Stack>
      <StatusBar style="dark" />
    </AppProviders>
  )
}
