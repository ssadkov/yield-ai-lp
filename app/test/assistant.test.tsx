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
  [
    { position: 'position-mint' },
    'Explain the deposit, value, unclaimed fees and range risk for my position position-mint. What should I watch next?',
  ],
] as const)('keeps the Ask AI draft through sign-in until Send is pressed', async (params, draft) => {
  route.params = params
  const screen = await render(<Assistant />)
  expect(await screen.findByDisplayValue(draft)).toBeTruthy()
  await fireEvent.press(screen.getByText('Sign in with wallet'))
  expect(await screen.findByText('Start a private chat')).toBeTruthy()
  expect(screen.getByDisplayValue(draft)).toBeTruthy()
  expect(chat).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByText('Explain my earnings'))
  expect(
    screen.getByDisplayValue(
      'Summarize my positions. Separate opening deposits, current value, unclaimed fees and the risks to future fees.',
    ),
  ).toBeTruthy()
  expect(chat).not.toHaveBeenCalled()
  chat.mockResolvedValueOnce({ message: { role: 'assistant', content: 'Test reply' } })
  await fireEvent.press(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByText('Test reply')).toBeTruthy()
})

it('requires fresh attestation and never sends a private draft through standard chat', async () => {
  route.params = { prompt: 'Private question' }
  await AsyncStorage.setItem('ylp:ai:mode', 'private')
  const screen = await render(<Assistant />)
  await fireEvent.press(await screen.findByText('Sign in with wallet'))
  expect(await screen.findByText(/Verifying the NEAR model/)).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Send question' }))
  expect(chat).not.toHaveBeenCalled()
  expect(screen.getByDisplayValue('Private question')).toBeTruthy()
})

it('keeps a private draft out of standard chat when switching modes', async () => {
  route.params = {}
  await AsyncStorage.setItem('ylp:ai:mode', 'private')
  const screen = await render(<Assistant />)
  await fireEvent.changeText(await screen.findByLabelText('Message to the assistant'), 'Local private draft')
  await fireEvent.press(screen.getByText('Start a standard chat'))
  expect(screen.queryByDisplayValue('Local private draft')).toBeNull()
  expect(chat).not.toHaveBeenCalled()
})
