import { describe, expect, it } from 'vitest'
import { webcrypto } from 'node:crypto'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { ed25519 } from '@noble/curves/ed25519'
import { createClientKeys, decryptFromModel, encryptToModel, toHex } from '../ai/e2ee'
import { runTurn, newHistory, type ChatFn } from '../ai/agent'
import { runTool, summariseTx, TOOL_DEFS } from '../ai/tools'
import { signIn } from '../ai/client'
import { privateChat } from '../ai/private-chat'
import { signInMessage } from '@core/ai/siws'
import type { Api } from '../api'

describe('e2ee port', () => {
  it('encrypts all chat and tool fields and decrypts only private answers', async () => {
    const model = createClientKeys()
    const request = {
      model: 'test/model',
      max_tokens: 900,
      tool_choice: 'auto' as const,
      tools: TOOL_DEFS,
      messages: [
        ...newHistory(),
        { role: 'user' as const, content: 'secret question' },
        {
          role: 'assistant' as const,
          content: null,
          tool_calls: [
            {
              id: 'call_1',
              type: 'function' as const,
              function: { name: 'get_pool', arguments: '{"pool":"secret pool"}' },
            },
          ],
        },
        { role: 'tool' as const, tool_call_id: 'call_1', content: 'secret result' },
      ],
    }
    const mockFetch: typeof fetch = async (_, init) => {
      const headers = new Headers(init?.headers)
      expect(headers.get('x-encryption-version')).toBe('2')
      expect(headers.get('x-model-pub-key')).toBe(toHex(model.edPublic))
      expect(String(init?.body)).not.toMatch(/secret|get_pool|CoinGecko/)
      const wire = JSON.parse(String(init?.body))
      const open = (s: string) => decryptFromModel(s, model.xSecret)
      expect(open(wire.messages[1].content)).toBe('secret question')
      expect(open(wire.messages[2].tool_calls[0].function.arguments)).toContain('secret pool')
      expect(open(wire.messages[3].content)).toBe('secret result')
      expect(open(wire.tools[0].function.name)).toBe('get_pool')
      const content = encryptToModel('Private reply', headers.get('x-client-pub-key')!)
      return new Response(
        JSON.stringify({ privacy: { mode: 'private', e2ee: true }, message: { role: 'assistant', content } }),
      )
    }
    const reply = await privateChat('session', request, toHex(model.edPublic), mockFetch)
    expect(reply.message.content).toBe('Private reply')
    const plain = { privacy: { mode: 'private', e2ee: true }, message: { role: 'assistant', content: 'plain text' } }
    await expect(
      privateChat('session', request, toHex(model.edPublic), async () => new Response(JSON.stringify(plain))),
    ).rejects.toThrow()
  })
  it('round-trips to a model key (model decrypts with its X25519 secret)', () => {
    const model = createClientKeys()
    const ct = encryptToModel('how wide should my range be?', toHex(model.edPublic))
    expect(ct.length).toBeGreaterThan(112)
    expect(decryptFromModel(ct, model.xSecret)).toBe('how wide should my range be?')
  })
  it('HKDF matches the WebCrypto HKDF used upstream (wire compatible)', async () => {
    const shared = webcrypto.getRandomValues(new Uint8Array(32))
    const info = new TextEncoder().encode('ed25519_encryption')
    const key = await webcrypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits'])
    const bits = new Uint8Array(
      await webcrypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, key, 256),
    )
    expect(toHex(hkdf(sha256, shared, new Uint8Array(0), info, 32))).toBe(toHex(bits))
  })
})

const fakeApi = {
  pool: async () => ({
    pool: { address: 'P' },
    market: { volume24hUsd: 1 },
    guard: { verdict: 'ok', checks: [] },
    sources: [{ kind: 'coingecko', label: 'CG' }],
  }),
  positions: async () => ({ positions: [], sources: [] }),
} as unknown as Api

describe('agent loop', () => {
  it('runs a tool call, returns the final text and the proposed action card', async () => {
    let step = 0
    const seen: unknown[] = []
    const chat: ChatFn = async (body) => {
      seen.push(body)
      step += 1
      if (step === 1)
        return {
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              { id: 't1', type: 'function', function: { name: 'get_pool', arguments: '{"pool":"P"}' } },
              {
                id: 't2',
                type: 'function',
                function: {
                  name: 'propose_action',
                  arguments: '{"action":"open","pool":"P","widthPct":10,"reason":"±10 % fits a week"}',
                },
              },
            ],
          },
        }
      return { message: { role: 'assistant', content: 'Use ±10 % (CoinGecko).' } }
    }
    const history = newHistory()
    const r = await runTurn({ history, userText: 'width?', model: 'm', chat, tools: { api: fakeApi } })
    expect(r.text).toBe('Use ±10 % (CoinGecko).')
    expect(r.actions).toEqual([{ action: 'open', pool: 'P', widthPct: 10, reason: '±10 % fits a week' }])
    expect(r.toolsUsed).toEqual(['get_pool', 'propose_action'])
    const toolMsg = history.find((m) => m.role === 'tool') as { content: string }
    expect(JSON.parse(toolMsg.content).sources[0].kind).toBe('coingecko')
    expect((seen[0] as { tools: unknown[] }).tools).toHaveLength(TOOL_DEFS.length)
  })
  it('stops after MAX_STEPS even if the model keeps calling tools', async () => {
    const chat: ChatFn = async () => ({
      message: {
        role: 'assistant',
        content: 'partial',
        tool_calls: [{ id: 'x', type: 'function', function: { name: 'get_my_positions', arguments: '{}' } }],
      },
    })
    const r = await runTurn({
      history: newHistory(),
      userText: 'loop',
      model: 'm',
      chat,
      tools: { api: fakeApi, owner: 'O' },
    })
    expect(r.text).toBe('partial')
  })
})

describe('tools', () => {
  it('propose_action validates: open needs a pool, others a position; never builds a transaction', async () => {
    expect(
      (await runTool('propose_action', '{"action":"claim","reason":"x"}', { api: fakeApi })).action,
    ).toBeUndefined()
    expect(
      (await runTool('propose_action', '{"action":"open","pool":"P","amountUsd":-1,"reason":"x"}', { api: fakeApi }))
        .action,
    ).toBeUndefined()
    const ok = await runTool('propose_action', '{"action":"close","positionMint":"M","reason":"x"}', { api: fakeApi })
    expect(ok.action?.action).toBe('close')
    expect(JSON.parse(ok.content).note).toMatch(/nothing has happened/)
  })
  it('unknown tool and bad JSON fail softly', async () => {
    expect(JSON.parse((await runTool('sign_tx', '{}', { api: fakeApi })).content).ok).toBe(false)
    expect(JSON.parse((await runTool('get_pool', '{', { api: fakeApi })).content).ok).toBe(false)
  })
  it('summariseTx flags the Yield AI fee memo', () => {
    const s = summariseTx({
      meta: { err: null, fee: 5000, logMessages: ['Program log: Memo (len 18): "yield-ai-lp:fee:v1"'] },
      transaction: { message: { instructions: [] } },
    })
    expect(s.yieldAiFee).toBe(true)
    expect(s.feeSol).toBeCloseTo(0.000005)
  })
})

describe('sign-in client', () => {
  it('builds the text itself and refuses a challenge for another wallet', async () => {
    const secret = ed25519.utils.randomPrivateKey()
    const wallet = 'WaLLet1111111111111111111111111111111111111'
    const now = Date.now()
    const challenge = {
      wallet,
      domain: 'yieldai.app',
      nonce: 'a'.repeat(32),
      issuedAt: now,
      expiresAt: now + 60_000,
      tag: 't',
    }
    let signedText = ''
    const f = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/challenge')) return new Response(JSON.stringify(challenge))
      const b = JSON.parse(String(init!.body))
      return new Response(JSON.stringify({ token: `tok:${b.signature.length}`, expiresAt: now + 1 }))
    }) as unknown as typeof fetch
    const r = await signIn(
      wallet,
      async (m) => {
        signedText = new TextDecoder().decode(m)
        return ed25519.sign(m, secret)
      },
      f,
    )
    expect(signedText).toBe(signInMessage(challenge))
    expect(r.token.startsWith('tok:')).toBe(true)
    await expect(
      signIn('Other111111111111111111111111111111111111111', async () => new Uint8Array(64), f),
    ).rejects.toThrow(/another wallet/)
  })
})
