import type { ChatMessage, CompletionBody, ToolCall } from './agent'
import { aiChat } from './client'
import { createClientKeys, clientPubHex, encryptToModel, decryptFromModel } from './e2ee'

/** NEAR v2 field encryption, matching yield-ai-agent. Only opaque call IDs and routing metadata stay visible. */
export async function privateChat(token: string, body: CompletionBody, modelKey: string, f: typeof fetch = fetch) {
  const keys = createClientKeys()
  const seal = (value: string) => encryptToModel(value, modelKey)
  const open = (value: string) => decryptFromModel(value, keys.xSecret)
  function mapCall(call: ToolCall, transform: (s: string) => string): ToolCall {
    if (!/^[\w-]{1,128}$/.test(call.id) || call.type !== 'function') throw new Error('Invalid private tool call.')
    return {
      id: call.id,
      type: 'function',
      function: { name: transform(call.function.name), arguments: transform(call.function.arguments) },
    }
  }
  const messages = body.messages.map((m: ChatMessage) => {
    if (m.role === 'assistant' && m.tool_calls?.length)
      return {
        role: m.role,
        content: m.content ? seal(m.content) : null,
        tool_calls: m.tool_calls.map((call) => mapCall(call, seal)),
      }
    return {
      role: m.role,
      content: seal(m.content ?? ''),
      ...(m.role === 'tool' ? { tool_call_id: m.tool_call_id } : {}),
    }
  })
  const tools = body.tools.map(({ function: fn }) => ({
    type: 'function',
    function: {
      name: seal(fn.name),
      description: seal(fn.description),
      parameters: seal(JSON.stringify(fn.parameters)),
    },
  }))
  const reply = await aiChat(
    token,
    { model: body.model, max_tokens: body.max_tokens, messages, tools, tool_choice: 'auto' },
    f,
    {
      'x-encryption-version': '2',
      'x-signing-algo': 'ed25519',
      'x-client-pub-key': clientPubHex(keys),
      'x-model-pub-key': modelKey,
      'x-encrypt-all-fields': 'true',
    },
  )
  const m = reply.message
  if (
    reply.privacy.mode !== 'private' ||
    !reply.privacy.e2ee ||
    m?.role !== 'assistant' ||
    (!m.content && !m.tool_calls?.length)
  ) {
    throw new Error('An encrypted answer was not returned.')
  }
  return {
    ...reply,
    message: {
      role: m.role,
      content: m.content ? open(m.content) : null,
      tool_calls: m.tool_calls?.map((call) => mapCall(call, open)),
    },
  }
}
