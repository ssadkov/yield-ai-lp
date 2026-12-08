import { describe, expect, it } from 'vitest'
import { explainRpcError } from '../rpc-errors'

// Logs and err as returned by mainnet simulateTransaction for the failed rebalance close (2026-12-08).
const closeFail = {
  message: 'Transaction simulation failed',
  data: {
    err: { InstructionError: [2, { Custom: 6018 }] },
    logs: ['Program whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc failed: custom program error: 0x1782'],
  },
}

describe('explainRpcError', () => {
  it('explains a Whirlpool slippage failure', () => {
    expect(explainRpcError(closeFail)).toMatch(/price moved more than the allowed slippage/)
  })
  it('explains insufficient token funds', () => {
    expect(
      explainRpcError({
        message: 'Transaction simulation failed',
        data: { err: { InstructionError: [4, { Custom: 1 }] }, logs: ['Program log: Error: insufficient funds'] },
      }),
    ).toMatch(/does not hold enough tokens/)
  })
  it('does not treat another program’s code 6018 as slippage', () => {
    const r = explainRpcError({ message: 'Transaction simulation failed', data: { err: closeFail.data.err, logs: [] } })
    expect(r).toBe('Transaction simulation failed (program error 6018)')
  })
  it('keeps plain messages', () => {
    expect(explainRpcError({ message: 'Blockhash not found' })).toBe('Blockhash not found')
    expect(explainRpcError({}, 'sendTransaction failed')).toBe('sendTransaction failed')
  })
})
