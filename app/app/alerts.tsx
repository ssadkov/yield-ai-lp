import { useEffect, useState } from 'react'
import { ScrollView, Switch, Text, View } from 'react-native'
import * as Notifications from 'expo-notifications'
import * as Device from 'expo-device'
import Constants from 'expo-constants'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, Card, Chip, Empty, ErrorBox } from '@/components/ui'
import { colors, s } from '@/constants/theme'
import { api } from '@/lib/api'

type Kind = 'near-edge' | 'out-of-range' | 'back-in-range' | 'peg' | 'vol-spike' | 'fee-drop'
const KINDS: [Kind, string][] = [
  ['out-of-range', 'Price left my range'],
  ['near-edge', 'Price is near an edge'],
  ['back-in-range', 'Price came back into range'],
  ['vol-spike', 'Volatility spike (CoinGecko)'],
  ['fee-drop', 'Trading volume dropped (CoinGecko)'],
  ['peg', 'A pegged token lost its peg (CoinGecko)'],
]
const STORE = 'ylp:alerts:v1'

async function pushToken(): Promise<string> {
  if (!Device.isDevice) throw new Error('Push notifications need a real device.')
  const perm = await Notifications.getPermissionsAsync()
  const granted = perm.granted || (await Notifications.requestPermissionsAsync()).granted
  if (!granted) throw new Error('Notifications are turned off for this app.')
  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    Constants.easConfig?.projectId
  const t = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)
  return t.data
}

export default function Alerts() {
  const wallet = useSeekerWallet()
  const owner = wallet.account?.address
  const [kinds, setKinds] = useState<Kind[]>(KINDS.map(([k]) => k))
  const [edge, setEdge] = useState(0.25)
  const [quiet, setQuiet] = useState(true)
  const [token, setToken] = useState<string | null>(null)
  const [status, setStatus] = useState<string>('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    AsyncStorage.getItem(STORE)
      .then((raw) => {
        if (!raw) return
        const j = JSON.parse(raw) as { kinds: Kind[]; edge: number; quiet: boolean; token: string | null }
        setKinds(j.kinds)
        setEdge(j.edge)
        setQuiet(j.quiet)
        setToken(j.token)
      })
      .catch(() => {})
  }, [])

  if (!owner) return <Empty text="Connect your wallet first: alerts watch that wallet's positions." />

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const t = token ?? (await pushToken())
      const tz = -new Date().getTimezoneOffset()
      await api.subscribe({
        owner,
        expoPushToken: t,
        settings: {
          kinds,
          nearEdgeThreshold: edge,
          quietHours: quiet ? { startHour: 23, endHour: 7, tzOffsetMinutes: tz } : null,
        },
      })
      setToken(t)
      await AsyncStorage.setItem(STORE, JSON.stringify({ kinds, edge, quiet, token: t }))
      setStatus('Alerts are on. The server checks your positions every few minutes.')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  async function off() {
    if (!token || !owner) return
    setBusy(true)
    try {
      await api.unsubscribe({ owner, expoPushToken: token })
      setStatus('Alerts are off.')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  const toggle = (k: Kind) => setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]))

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.scroll}>
      <Text style={s.h1}>Watch my ranges</Text>
      <Text style={s.muted}>Choose when to get notified. Alerts never move your funds.</Text>
      <Card>
        <Text style={s.h2}>Notify me when</Text>
        {KINDS.map(([k, label]) => (
          <View key={k} style={s.row}>
            <Text style={[s.text, { flex: 1 }]}>{label}</Text>
            <Switch
              value={kinds.includes(k)}
              onValueChange={() => toggle(k)}
              accessibilityLabel={label}
              trackColor={{ true: colors.accent }}
            />
          </View>
        ))}
      </Card>
      <Card>
        <Text style={s.h2}>When to warn me</Text>
        <Text style={s.muted}>
          Alert me in the last {Math.round(edge * 100)}% of the distance from the middle to either edge. A higher number
          warns earlier.
        </Text>
        <View style={s.rowWrap}>
          {[0.15, 0.25, 0.4].map((v) => (
            <Chip key={v} label={`${Math.round(v * 100)}%`} selected={edge === v} onPress={() => setEdge(v)} />
          ))}
        </View>
        <View style={s.row}>
          <Text style={[s.text, { flex: 1 }]}>
            Quiet hours 23:00–07:00. Only send alerts when price leaves the range.
          </Text>
          <Switch
            value={quiet}
            onValueChange={setQuiet}
            accessibilityLabel="Quiet hours"
            trackColor={{ true: colors.accent }}
          />
        </View>
      </Card>
      {error ? <ErrorBox error={error} /> : null}
      {status ? <Text style={[s.text, { color: colors.accent }]}>{status}</Text> : null}
      <Button title={token ? 'Save changes' : 'Turn on alerts'} busy={busy} onPress={save} />
      {token ? <Button title="Turn alerts off" kind="secondary" busy={busy} onPress={off} /> : null}
      <Text style={s.small}>
        Your wallet address and an Expo push token are stored on the Yield AI LP server along with your alert
        preferences. Tapping an alert opens the position with the rebalance sheet.
      </Text>
    </ScrollView>
  )
}
