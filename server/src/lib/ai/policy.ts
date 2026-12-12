/**
 * What the AI proxy forwards with our API key. Anything else is refused, so the key cannot be used
 * for other models, oversized requests or built-in paid tools.
 *
 * The E2EE checks (`checkE2eeHeaders`, ciphertext fields) are adapted from
 * github.com/ssadkov/yield-ai-agent `src/lib/advisor/proxyPolicy.ts` (MIT, © 2026 Yield AI,
 * commit 63c984e5). "Standard" mode (plaintext through this server) is new for Yield AI LP.
 */

import { z } from "zod";

export const MAX_BODY_BYTES = 200_000;
export const MAX_OUTPUT_TOKENS = 1200;
export const MAX_MESSAGES = 60;
export const MAX_CONTENT_CHARS = 12_000;

/** Tools the app defines (SPEC §9). The model may call only these. */
export const ALLOWED_TOOLS = [
  "get_pool",
  "find_pools",
  "token_safety",
  "plan_range",
  "get_my_positions",
  "explain_alert",
  "explain_transaction",
  "propose_action",
] as const;

export type PolicyResult = { ok: true } | { ok: false; status: number; error: string };
const ok: PolicyResult = { ok: true };
const deny = (status: number, error: string): PolicyResult => ({ ok: false, status, error });

const HEX = /^[0-9a-f]+$/i;
const HEX_64 = /^[0-9a-f]{64}$/i;
function isCiphertext(v: unknown): boolean {
  return typeof v === "string" && v.length >= 144 && v.length % 2 === 0 && HEX.test(v);
}

type Msg = { role?: unknown; content?: unknown; tool_calls?: unknown; tool_call_id?: unknown };
type Body = { model?: unknown; messages?: unknown; tools?: unknown; max_tokens?: unknown; max_completion_tokens?: unknown; n?: unknown; stream?: unknown };

function checkCommon(body: Body, models: ReadonlySet<string>): PolicyResult {
  if (typeof body.model !== "string" || !models.has(body.model)) return deny(403, "Model not allowed");
  const caps = [body.max_tokens, body.max_completion_tokens].filter((v) => v !== undefined);
  const capOk = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_OUTPUT_TOKENS;
  if (caps.length === 0 || !caps.every(capOk)) return deny(400, `max_tokens must be 1..${MAX_OUTPUT_TOKENS}`);
  if (body.n !== undefined && body.n !== 1) return deny(400, "n must be 1");
  if (body.stream !== undefined && body.stream !== false) return deny(400, "streaming is not supported");
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MAX_MESSAGES) {
    return deny(400, `messages must have 1..${MAX_MESSAGES} entries`);
  }
  return ok;
}

/** Standard (not end-to-end encrypted) mode: plaintext, our tools only. */
export function checkStandardBody(raw: string, models: ReadonlySet<string>): PolicyResult {
  if (raw.length > MAX_BODY_BYTES) return deny(413, "Request too large");
  let body: Body;
  try {
    body = JSON.parse(raw) as Body;
  } catch {
    return deny(400, "Body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return deny(400, "Body must be an object");
  for (const k of Object.keys(body)) {
    if (!["model", "messages", "tools", "max_tokens", "max_completion_tokens", "n", "stream", "temperature", "tool_choice"].includes(k)) {
      return deny(400, `Unexpected field: ${k}`);
    }
  }
  const c = checkCommon(body, models);
  if (!c.ok) return c;
  for (const m of body.messages as Msg[]) {
    if (!m || typeof m !== "object") return deny(400, "Invalid message");
    if (!["system", "user", "assistant", "tool"].includes(String(m.role))) return deny(400, "Invalid role");
    const hasCalls = Array.isArray(m.tool_calls) && m.tool_calls.length > 0;
    if (m.content === null || m.content === undefined) {
      if (!(m.role === "assistant" && hasCalls)) return deny(400, "Message content required");
    } else if (typeof m.content !== "string" || m.content.length > MAX_CONTENT_CHARS) {
      return deny(400, "Message content must be text up to 12 000 characters");
    }
    if (hasCalls) {
      for (const call of m.tool_calls as Array<{ function?: { name?: unknown } }>) {
        if (!(ALLOWED_TOOLS as readonly string[]).includes(String(call?.function?.name))) return deny(400, "Unknown tool call");
      }
    }
  }
  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools)) return deny(400, "tools must be an array");
    for (const t of body.tools as Array<{ type?: unknown; function?: { name?: unknown } }>) {
      if (t?.type !== "function") return deny(400, "Only function tools are allowed");
      if (!(ALLOWED_TOOLS as readonly string[]).includes(String(t.function?.name))) return deny(400, "Tool not allowed");
    }
  }
  return ok;
}

/** E2EE (NEAR AI v2) request headers: the server forwards ciphertext only. */
export function checkE2eeHeaders(headers: Headers): PolicyResult {
  if (headers.get("x-encryption-version") !== "2") return deny(400, "E2EE v2 required");
  if (headers.get("x-signing-algo") !== "ed25519") return deny(400, "x-signing-algo must be ed25519");
  if (!HEX_64.test(headers.get("x-client-pub-key") ?? "")) return deny(400, "x-client-pub-key required");
  if (!HEX_64.test(headers.get("x-model-pub-key") ?? "")) return deny(400, "x-model-pub-key required");
  return ok;
}

/** E2EE body: every message content is ciphertext; tools are encrypted function definitions. */
const ciphertext = z.string().refine(isCiphertext);
const callId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const privateCall = z.object({ id: callId, type: z.literal("function"), function: z.object({
  name: ciphertext, arguments: ciphertext,
}).strict() }).strict();
const privateRequest = z.object({
  model: z.string(), max_tokens: z.number(), tool_choice: z.literal("auto").optional(),
  messages: z.array(z.union([
    z.object({ role: z.enum(["system", "user", "assistant"]), content: ciphertext }).strict(),
    z.object({ role: z.literal("assistant"), content: ciphertext.nullable(), tool_calls: z.array(privateCall).min(1).max(16) }).strict(),
    z.object({ role: z.literal("tool"), content: ciphertext, tool_call_id: callId }).strict(),
  ])).min(1).max(MAX_MESSAGES),
  tools: z.array(z.object({ type: z.literal("function"), function: z.object({
    name: ciphertext, description: ciphertext, parameters: ciphertext,
  }).strict() }).strict()).max(ALLOWED_TOOLS.length).optional(),
}).strict();

export function checkE2eeBody(raw: string, models: ReadonlySet<string>): PolicyResult {
  if (raw.length > MAX_BODY_BYTES * 5) return deny(413, "Request too large");
  let body: Body;
  try {
    body = JSON.parse(raw) as Body;
  } catch {
    return deny(400, "Body must be JSON");
  }
  if (!privateRequest.safeParse(body).success) return deny(400, "Invalid encrypted chat request");
  return checkCommon(body, models);
}
