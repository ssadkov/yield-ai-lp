/**
 * One assistant turn with tool use. Adapted from github.com/ssadkov/yield-ai-agent
 * `src/lib/advisor/runTurn.ts` (MIT, © 2026 Yield AI, commit 63c984e5): same loop (model → tool
 * calls run on the client → results back → up to N steps). The caller selects the
 * standard or encrypted transport for the entire conversation.
 */
import { SYSTEM_PROMPT, TOOL_DEFS, runTool, type ProposedAction, type ToolContext } from './tools'

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ChatReply {
  message: { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] } | null
}

export type CompletionBody = {
  model: string
  max_tokens: number
  messages: ChatMessage[]
  tools: typeof TOOL_DEFS
  tool_choice: 'auto'
}
export type ChatFn = (body: CompletionBody) => Promise<ChatReply>

export const MAX_STEPS = 4

export function newHistory(): ChatMessage[] {
  return [{ role: 'system', content: SYSTEM_PROMPT }]
}

export async function runTurn(options: {
  history: ChatMessage[]
  userText: string
  model: string
  chat: ChatFn
  tools: ToolContext
  onStatus?: (s: string) => void
}): Promise<{ text: string; actions: ProposedAction[]; toolsUsed: string[] }> {
  const { history, chat, model } = options
  history.push({ role: 'user', content: options.userText.slice(0, 4000) })
  const actions: ProposedAction[] = []
  const toolsUsed: string[] = []
  for (let step = 0; step < MAX_STEPS; step += 1) {
    options.onStatus?.(step === 0 ? 'Thinking…' : 'Using tools…')
    const reply = await chat({ model, max_tokens: 900, messages: history, tools: TOOL_DEFS, tool_choice: 'auto' })
    const msg = reply.message
    if (!msg) break
    const calls = msg.tool_calls ?? []
    if (calls.length === 0 || step === MAX_STEPS - 1) {
      const text = (msg.content ?? '').trim() || 'I could not produce an answer.'
      history.push({ role: 'assistant', content: text })
      return { text, actions, toolsUsed }
    }
    history.push({ role: 'assistant', content: msg.content ?? null, tool_calls: calls })
    for (const c of calls) {
      options.onStatus?.(`Tool: ${c.function.name}`)
      toolsUsed.push(c.function.name)
      const r = await runTool(c.function.name, c.function.arguments, options.tools)
      if (r.action) actions.push(r.action)
      history.push({ role: 'tool', tool_call_id: c.id, content: r.content.slice(0, 11_000) })
    }
  }
  const text = 'I could not finish this answer.'
  history.push({ role: 'assistant', content: text })
  return { text, actions, toolsUsed }
}
