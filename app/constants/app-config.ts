import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import { createSolanaDevnet, createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'

/** Build-time config. Everything here is public; no keys ever live in the app bundle (SPEC §4). */
export class AppConfig {
  static identity: DappIdentity = { name: 'Yield AI LP', uri: 'https://yieldai.app' }
  static apiBase: string = (process.env.EXPO_PUBLIC_API_BASE ?? 'http://10.0.2.2:3000').replace(/\/$/, '')
  static rpcUrl: string = process.env.EXPO_PUBLIC_SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com'
  /** Pinned Yield AI fee recipient and maximum share (SPEC §8). Empty recipient = the app refuses any fee transfer. */
  static feeRecipient: string = (process.env.EXPO_PUBLIC_FEE_RECIPIENT ?? '').trim()
  static feeBpsMax: number = clampBps(Number(process.env.EXPO_PUBLIC_FEE_BPS_MAX ?? '1000'))
  static defaultPool = 'HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM'
  static networks: SolanaCluster[] = [
    // Orca pools and positions live on mainnet; devnet stays for wallet testing only.
    createSolanaMainnet({ url: process.env.EXPO_PUBLIC_SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com' }),
    createSolanaDevnet({ url: 'https://api.devnet.solana.com' }),
  ]
}

function clampBps(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(10_000, Math.floor(n))) : 0
}
