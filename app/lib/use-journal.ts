import AsyncStorage from '@react-native-async-storage/async-storage'
import { Journal } from './journal'

/** One journal for the app, persisted in AsyncStorage (device-local, never uploaded). */
export const journal = new Journal({
  getItem: (k) => AsyncStorage.getItem(k),
  setItem: (k, v) => AsyncStorage.setItem(k, v),
})
