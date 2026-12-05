import { redirectWalletReturn } from '@/lib/wallet-return'

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  return redirectWalletReturn(path, initial)
}
