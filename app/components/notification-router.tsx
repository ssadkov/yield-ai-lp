import { useEffect } from 'react'
import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { deepLinkToPath } from '@/lib/deep-link'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

/** Tap on an alert → open its deep link (e.g. Position detail with the rebalance sheet open). */
export function NotificationRouter() {
  const last = Notifications.useLastNotificationResponse()
  useEffect(() => {
    if (Platform.OS === 'android') {
      Notifications.setNotificationChannelAsync('alerts', {
        name: 'Position alerts',
        importance: Notifications.AndroidImportance.HIGH,
      }).catch(() => {})
    }
  }, [])
  useEffect(() => {
    const url = last?.notification.request.content.data?.url
    const path = typeof url === 'string' ? deepLinkToPath(url) : null
    if (path) router.push(path as never)
  }, [last])
  return null
}
