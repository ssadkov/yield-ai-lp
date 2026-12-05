import {
  DappIdentity,
  SeekerConnect,
  SeekerSignInPayload,
  SeekerSignInResult,
  StoredAuthorization,
} from '@solana-mobile/seeker-connect-react-native'
import {
  Address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionEncoder,
  Instruction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Linking } from 'react-native'
import { WALLET_RETURN_URL } from '@/lib/wallet-return'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Client, createDefaultClient, SolanaCluster } from '@wallet-ui/react-native-kit'
import { createContext, PropsWithChildren, useContext, useMemo } from 'react'

export interface SeekerWalletAccount {
  address: Address
  label: string
}

export interface SeekerWalletContextValue {
  account?: SeekerWalletAccount
  chain: string
  client: Client
  /** `anyWallet`: let Android offer every installed MWA wallet (Phantom, Solflare…) instead of the Seeker wallet. */
  connect: (opts?: { anyWallet?: boolean }) => Promise<SeekerWalletAccount>
  disconnect: () => Promise<void>
  identity: DappIdentity
  sendTransactions: (instructions: Instruction[]) => Promise<string>
  signIn: (payload?: SeekerSignInPayload) => Promise<SeekerSignInResult>
  signMessages: (message: Uint8Array) => Promise<Uint8Array>
  /** Sign only (no send): the app journals signed bytes before sending (SPEC §7). */
  signTransactions: (payloads: Uint8Array[]) => Promise<Uint8Array[]>
}

/**
 * Seeker Connect first tries the wallet that handles `firstConnectWalletBaseUri` (by default the Seeker wallet) and
 * only when no MWA wallet handles it sends the plain `solana-wallet:` intent, which lets Android offer every wallet.
 * No app handles this URI, so "any wallet" mode always gets that choice. The mode is kept so later signing requests
 * go to the wallet that was chosen, not back to the Seeker wallet.
 */
const ANY_WALLET_BASE_URI = 'https://wallet-choice.invalid'
const WALLET_MODE_KEY = 'yieldai-lp.wallet-mode'
type WalletMode = 'seeker' | 'any'
let walletMode: WalletMode = 'seeker'

async function configure(chain: string, identity: DappIdentity) {
  await SeekerConnect.configure({
    chain,
    identity,
    ...(walletMode === 'any' ? { firstConnectWalletBaseUri: ANY_WALLET_BASE_URI } : {}),
  })
}

/**
 * Some wallets (Jupiter Mobile) keep their approval screen open after the MWA session ends, so the
 * user sees a dead "Confirm" button and may swipe the app away mid-send. Re-opening our own
 * single-task activity finishes whatever sits above it in our task. Only for the any-wallet path:
 * Seeker Wallet closes itself.
 */
async function backToApp<T>(work: Promise<T>): Promise<T> {
  try {
    return await work
  } finally {
    if (walletMode === 'any') Linking.openURL(WALLET_RETURN_URL).catch(() => undefined)
  }
}

async function setWalletMode(mode: WalletMode) {
  walletMode = mode
  await AsyncStorage.setItem(WALLET_MODE_KEY, mode)
}

const SeekerWalletContext = createContext<SeekerWalletContextValue>({} as SeekerWalletContextValue)

export function useSeekerWallet() {
  return useContext(SeekerWalletContext)
}

export function SeekerWalletProvider({
  children,
  cluster,
  identity,
}: PropsWithChildren<{ cluster: SolanaCluster; identity: DappIdentity }>) {
  const chain = cluster.id
  const queryClient = useQueryClient()
  const queryKey = useMemo(() => ['seeker-authorization', chain], [chain])
  const { data: authorization } = useQuery({
    queryKey,
    queryFn: async () => {
      walletMode = (await AsyncStorage.getItem(WALLET_MODE_KEY)) === 'any' ? 'any' : 'seeker'
      await configure(chain, identity)
      const restored = await SeekerConnect.restore()
      return restored?.chain === chain ? restored : null
    },
  })
  const client = useMemo(() => createDefaultClient(cluster), [cluster])

  const value = useMemo<SeekerWalletContextValue>(() => {
    const account = toAccount(authorization)

    async function seeker() {
      await configure(chain, identity)
      return SeekerConnect
    }

    async function setAuthorization(next: StoredAuthorization | null) {
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, next)
    }

    function connected() {
      if (!account) throw new Error('Connect a wallet first')
      return account
    }

    return {
      account,
      chain,
      client,
      async connect(opts) {
        await setWalletMode(opts?.anyWallet ? 'any' : 'seeker')
        const next = await backToApp((await seeker()).connect())
        await setAuthorization(next)
        return toAccount(next)!
      },
      async disconnect() {
        await (await seeker()).disconnect()
        await setAuthorization(null)
        await setWalletMode('seeker')
      },
      identity,
      async sendTransactions(instructions) {
        const { address } = connected()
        const { value: latestBlockhash } = await client.rpc.getLatestBlockhash().send()
        const transaction = pipe(
          createTransactionMessage({ version: 0 }),
          (message) => setTransactionMessageFeePayer(address, message),
          (message) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, message),
          (message) => appendTransactionMessageInstructions(instructions, message),
          compileTransaction,
        )
        const payload = new Uint8Array(getTransactionEncoder().encode(transaction))
        const [signature] = await backToApp((await seeker()).signAndSendTransactions([payload]))
        return getBase58Decoder().decode(signature)
      },
      async signIn(payload) {
        const client = await seeker()
        const result = await backToApp(client.signIn(payload))
        await setAuthorization(await client.restore())
        return result
      },
      async signTransactions(payloads) {
        connected()
        return backToApp((await seeker()).signTransactions(payloads))
      },
      async signMessages(message) {
        const { address } = connected()
        const [signed] = await backToApp((await seeker()).signMessages([address], [message]))
        return signed
      },
    }
  }, [authorization, chain, client, identity, queryClient, queryKey])

  return <SeekerWalletContext.Provider value={value}>{children}</SeekerWalletContext.Provider>
}

function toAccount(authorization: StoredAuthorization | null | undefined): SeekerWalletAccount | undefined {
  const account = authorization?.accounts[0]
  return account ? { address: account.address as Address, label: account.label ?? account.address } : undefined
}
