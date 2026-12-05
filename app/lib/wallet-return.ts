/** Opened after a wallet request so a wallet that leaves its screen up is closed (see backToApp). */
export const WALLET_RETURN_URL = 'yieldailp://wallet-return'

/**
 * Expo Router hook for incoming links: the wallet-return link only brings the app forward and must
 * not navigate (null keeps the current screen); on a cold start it opens home. Other links pass.
 */
export function redirectWalletReturn(path: string, initial: boolean): string | null {
  if (/^(yieldailp:\/\/|\/)?wallet-return\/?$/.test(path)) return initial ? '/' : null
  return path
}
