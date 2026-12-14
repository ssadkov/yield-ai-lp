import { fireEvent, render } from '@testing-library/react-native'
import { expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Home from '@/app/index'
import { FEATURED_POOLS } from '@core/config'

const push = vi.hoisted(() => vi.fn())
vi.mock('expo-router', () => ({ router: { push } }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('../assets/yield/logo.png', () => ({ default: 1 }))
vi.mock('@/components/seeker-wallet-provider', () => ({ useSeekerWallet: () => ({ account: undefined }) }))
vi.mock('@/lib/balances', () => ({ walletAmounts: vi.fn() }))
vi.mock('@/lib/api', () => ({
  api: {
    featured: async () => ({
      pools: FEATURED_POOLS.map((p, i) => ({
        ...p,
        baseSymbol: ['cbBTC', 'SOL', 'GLDx', 'NVDAx'][i],
        quoteSymbol: 'USDC',
        feeAprPct: 36.5,
        guard: { verdict: 'ok' },
      })),
    }),
    volatility: async () => ({ volatility: { sigmaDaily: 0.02 } }),
  },
}))

it('compares four pools and carries the selected budget into a pool without connecting', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const screen = await render(
    <QueryClientProvider client={client}>
      <Home />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('GLDx / USDC')).toBeTruthy()
  expect(screen.getByText('Connect wallet')).toBeTruthy()
  expect(screen.queryByText('$0.00')).toBeNull()
  expect((await screen.findAllByText('Medium price risk')).length).toBe(4)
  expect(screen.getAllByText('$1.00 / day')).toHaveLength(4)
  await fireEvent.press(screen.getByLabelText('Preview fees on 100 dollars'))
  expect(screen.getAllByText('$0.10 / day')).toHaveLength(4)
  await fireEvent.press(screen.getByText('GLDx / USDC'))
  expect(push).toHaveBeenCalledWith({
    pathname: '/pool/[address]',
    params: { address: FEATURED_POOLS[2].address, budget: '100' },
  })
  await fireEvent.press(screen.getByLabelText('Open the AI advisor'))
  expect(push).toHaveBeenCalledWith({ pathname: '/assistant', params: { budget: '100' } })
  client.clear()
})
