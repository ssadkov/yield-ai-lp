import { fireEvent, render } from '@testing-library/react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, expect, it, vi } from 'vitest'
import Assistant from '@/app/assistant'

const route = vi.hoisted(() => ({ params: {} as { prompt?: string; position?: string } }))
const chat = vi.hoisted(() => vi.fn())
vi.mock('expo-router', () => ({ useLocalSearchParams: () => route.params, router: {} }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('@/components/near-verifier', () => ({ NearVerifier: () => null }))
vi.mock('@/components/seeker-wallet-provider', () => ({
  useSeekerWallet: () => ({ account: { address: 'test-wallet' } }),
}))
vi.mock('@/lib/ai/client', () => ({
  signIn: async () => ({ token: 'test-session', expiresAt: Date.now() + 60_000 }),
  aiStatus: async () => ({
    provider: { configured: true, kind: 'near', model: 'test-model' },
    allowance: {
      allowed: true,
      usedToday: 0,
      freePerDay: 3,
      feesPaidUsd: 0,
      feeCredits: 0,
      feeCreditsUsed: 0,
      feeTxCount: 0,
    },
  }),
  aiChat: chat,
}))

beforeEach(async () => {
  chat.mockReset()
  await AsyncStorage.clear()
})

it.each([
  [{ prompt: 'Should I rebalance this pool?' }, 'Should I rebalance this pool?'],
  [{ position: 'position-mint' }, 'Is my position position-mint close to leaving its range?'],
] as const)('keeps the Ask AI draft through sign-in until Send is pressed', async (params, draft) => {
  route.params = params
  const screen = await render(<Assistant />)
  expect(await screen.findByDisplayValue(draft)).toBeTruthy()
  await fireEvent.press(screen.getByText('Sign in with wallet'))
  expect(await screen.findByText('My earnings')).toBeTruthy()
  expect(screen.getByDisplayValue(draft)).toBeTruthy()
  expect(chat).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByText('My earnings'))
  expect(screen.getByDisplayValue('What did my positions earn so far?')).toBeTruthy()
  expect(chat).not.toHaveBeenCalled()
  chat.mockResolvedValueOnce({ message: { role: 'assistant', content: 'Test reply' } })
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }))
  expect(await screen.findByText('Test reply')).toBeTruthy()
})

it('requires fresh attestation and never sends a private draft through standard chat', async () => {
  route.params = { prompt: 'Private question' }
  await AsyncStorage.setItem('ylp:ai:mode', 'private')
  const screen = await render(<Assistant />)
  await fireEvent.press(await screen.findByText('Sign in with wallet'))
  expect(await screen.findByText(/Verifying the NEAR model/)).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }))
  expect(chat).not.toHaveBeenCalled()
  expect(screen.getByDisplayValue('Private question')).toBeTruthy()
})
