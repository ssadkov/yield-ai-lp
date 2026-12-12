# AI assistant: what is reused from yield-ai-agent

Source: [github.com/ssadkov/yield-ai-agent](https://github.com/ssadkov/yield-ai-agent), MIT,
© 2026 Yield AI, read at commit `63c984e5534bf9f0b47e705766f6d9485539bd8a` (2026-12-03). Files
copied or adapted here carry a header naming the origin file and commit.

## Copied (small changes)

| Here | From | Change |
| --- | --- | --- |
| `packages/core/src/ai/siws.ts` | `src/lib/credits/siws.ts` | Statement and URI for Yield AI LP; pure so React Native can import it. |
| `app/lib/ai/e2ee.ts` | `src/lib/advisor/e2ee.ts` | Private mode uses HKDF from `@noble/hashes`. A test compares the derived key with WebCrypto. |

## Adapted

| Here | From | What changed |
| --- | --- | --- |
| `server/src/lib/ai/session.ts` | `src/lib/credits/session.ts` | Same stateless HMAC challenge → Ed25519 signature → session token scheme. Solana only, Node `crypto` for Ed25519, header `x-ylp-session`, domain from `SIGN_IN_DOMAIN`. |
| `server/src/lib/ai/policy.ts` | `src/lib/advisor/proxyPolicy.ts` | E2EE header/ciphertext checks kept; new **standard-mode** policy (model allowlist, output cap, message/size limits, only our eight tools, no streaming, unknown fields refused). |
| `server/src/app/api/v1/ai/chat/route.ts` | `src/app/api/near/[...path]/route.ts` + `nearProxy.ts` | Same role: check session, policy, allowance; add the provider key; forward; never log bodies; never pass provider error bodies through. Non-streaming. |
| `app/lib/ai/agent.ts` | `src/lib/advisor/runTurn.ts` | The same four-step tool loop works over Standard and Private transports. |
| `app/lib/ai/tools.ts` | `src/lib/advisor/tools.ts` | Same pattern (tool definitions + client handlers, the model proposes, never signs). New LP tools: `get_pool`, `find_pools`, `token_safety`, `plan_range`, `get_my_positions`, `explain_alert`, `explain_transaction`, `propose_action`. Every result carries `sources`. |
| `server/src/lib/ai/credits.ts` | `src/lib/credits/realizedFees.ts` | Same pre/post token balance method to measure what the treasury received; here it counts the wallet's transactions with memo `yield-ai-lp:fee:v1` and the fee recipient's gain in each, valued with CoinGecko prices. |

## New

- Free daily allowance per wallet (`AI_FREE_REQUESTS_PER_DAY`, default 20) plus **credits from
  Yield AI fees the wallet paid on LP claims** (1 request per `AI_USD_PER_REQUEST`, default
  $0.01). Counters in memory or Upstash Redis. "Your LP fees pay for your AI."
- Chat screen (`app/app/assistant.tsx`): starter questions, action cards that open Plan or
  Position (and from there the normal Review & sign), allowance line, privacy badge.

## Privacy and verification

Standard is the initial mode. The proxy and AI provider can read messages. Switching modes
starts a fresh conversation and saves the choice on the phone.

Private adapts the NEAR v2 flow in `yield-ai-agent/src/lib/advisor/nearProxy.ts`. Metro bundles
`@nearai/inference-sdk` into a local HTML asset. The WebView receives the model name only.
It fetches fresh evidence directly from NEAR, verifies every report against the SDK nonce,
and requires a single verified Ed25519 key. The app rechecks after ten minutes.

`private-chat.ts` encrypts the system prompt, history, tool definitions, calls and results
on the device, and decrypts answer text and calls locally. Verification failure blocks sending.
The badge covers model attestation only. Response signatures are not verified.

Yield AI sees the sign-in wallet, API lookups, model, request sizes, message roles, call IDs and
usage. Device access can expose displayed text. The server adds the API key and forwards only
the permitted fields. The Seeker dev build completed an encrypted production turn with
`get_my_positions` on 2026-12-13.
