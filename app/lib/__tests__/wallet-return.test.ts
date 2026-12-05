import { describe, expect, it } from 'vitest'
import { redirectWalletReturn, WALLET_RETURN_URL } from '../wallet-return'

describe('wallet-return link', () => {
  it('does not navigate while the app is running', () => {
    expect(redirectWalletReturn(WALLET_RETURN_URL, false)).toBeNull()
    expect(redirectWalletReturn('/wallet-return', false)).toBeNull()
  })
  it('opens home on a cold start', () => {
    expect(redirectWalletReturn(WALLET_RETURN_URL, true)).toBe('/')
  })
  it('passes other links through', () => {
    expect(redirectWalletReturn('yieldailp://positions', false)).toBe('yieldailp://positions')
    expect(redirectWalletReturn('/position/abc?action=rebalance', false)).toBe('/position/abc?action=rebalance')
  })
})
