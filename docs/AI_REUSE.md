# AI assistant: what is reused from yield-ai-agent

Source: [github.com/ssadkov/yield-ai-agent](https://github.com/ssadkov/yield-ai-agent), MIT,
© 2026 Yield AI, read at commit `63c984e5534bf9f0b47e705766f6d9485539bd8a` (2026-12-03). Files
copied or adapted here carry a header naming the origin file and commit.

## Copied (small changes)

| Here | From | Change |
| --- | --- | --- |
| `packages/core/src/ai/siws.ts` | `src/lib/credits/siws.ts` | Statement and URI for Yield AI LP; pure so React Native can import it. |
| `app/lib/ai/e2ee.ts` | `src/lib/advisor/e2ee.ts` | HKDF from `@noble/hashes` instead of WebCrypto (no `crypto.subtle` in RN); a test proves the derived key is identical to WebCrypto's, so the wire format stays compatible. **Not used by the UI yet** (see below). |

## Adapted

| Here | From | What changed |
| --- | --- | --- |
| `server/src/lib/ai/session.ts` | `src/lib/credits/session.ts` | Same stateless HMAC challenge → Ed25519 signature → session token scheme. Solana only, Node `crypto` for Ed25519, header `x-ylp-session`, domain from `SIGN_IN_DOMAIN`. |
| `server/src/lib/ai/policy.ts` | `src/lib/advisor/proxyPolicy.ts` | E2EE header/ciphertext checks kept; new **standard-mode** policy (model allowlist, output cap, message/size limits, only our eight tools, no streaming, unknown fields refused). |
| `server/src/app/api/v1/ai/chat/route.ts` | `src/app/api/near/[...path]/route.ts` + `nearProxy.ts` | Same role: check session, policy, allowance; add the provider key; forward; never log bodies; never pass provider error bodies through. Non-streaming. |
| `app/lib/ai/agent.ts` | `src/lib/advisor/runTurn.ts` | Same loop (model → client-side tools → results → up to 4 steps), action cards instead of Safe deposit cards, no streaming, no E2EE. |
| `app/lib/ai/tools.ts` | `src/lib/advisor/tools.ts` | Same pattern (tool definitions + client handlers, the model proposes, never signs). New LP tools: `get_pool`, `find_pools`, `token_safety`, `plan_range`, `get_my_positions`, `explain_alert`, `explain_transaction`, `propose_action`. Every result carries `sources`. |
| `server/src/lib/ai/credits.ts` | `src/lib/credits/realizedFees.ts` | Same pre/post token balance method to measure what the treasury received; here it counts the wallet's transactions with memo `yield-ai-lp:fee:v1` and the fee recipient's gain in each, valued with CoinGecko prices. |

## New

- Free daily allowance per wallet (`AI_FREE_REQUESTS_PER_DAY`, default 20) plus **credits from
  Yield AI fees the wallet paid on LP claims** (1 request per `AI_USD_PER_REQUEST`, default
  $0.01). Counters in memory or Upstash Redis. "Your LP fees pay for your AI."
- Chat screen (`app/app/assistant.tsx`): starter questions, action cards that open Plan or
  Position (and from there the normal Review & sign), allowance line, privacy badge.

## Privacy: what this build does and does not do

- The assistant runs in **standard mode: not end-to-end encrypted**. The app sends plaintext to
  this server over HTTPS; the server adds the provider key and forwards to `AI_BASE_URL`
  (OpenAI-compatible; NEAR AI Cloud works). The server does not store or log message bodies,
  but the server operator and the AI provider could read them. The UI says exactly this.
- **E2EE is not enabled** because encrypting to a model key is only private after the device has
  verified the enclave's attestation (yield-ai-agent does this in the browser with
  `@nearai/inference-sdk`, which is not ported to React Native). The encryption primitives
  (`e2ee.ts`) and the server's ciphertext-only policy (`checkE2eeHeaders`, `checkE2eeBody`) are
  in place for that step. Known upstream issue since 2026-12-03: NEAR answer-signature
  verification fails on the request hash (nearai/inference-sdk#204); when E2EE ships, show an
  attestation badge, not a signature-verified badge, until it is fixed.

## Not verified here

- A real provider call (no `AI_API_KEY` in this environment; tests use a mocked provider).
- `signMessage` through MWA on a device (the app normalises MWA's "message + signature" payload
  to the 64-byte signature).
