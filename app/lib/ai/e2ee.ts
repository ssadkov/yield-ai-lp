/**
 * NEAR AI Cloud E2EE v2 helpers.
 * Copied from github.com/ssadkov/yield-ai-agent `src/lib/advisor/e2ee.ts` (MIT, © 2026 Yield AI,
 * commit 63c984e5). Change: HKDF from @noble/hashes instead of WebCrypto, so it runs in React
 * Native without crypto.subtle; random bytes come from react-native-get-random-values.
 * Wire: [eph_pub 32][nonce 24][ct+tag], hex.
 *
 * NOT USED BY THE UI YET: encrypting to a model key is only private after the enclave's
 * attestation is verified on the device, which needs the NEAR attestation verifier
 * (@nearai/inference-sdk) ported to React Native. Until then the assistant runs in "standard"
 * mode and says so. See docs/AI_REUSE.md.
 */
import { ed25519, x25519 } from '@noble/curves/ed25519'
import { xchacha20poly1305 } from '@noble/ciphers/chacha'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'

const INFO = new TextEncoder().encode('ed25519_encryption')

export type ClientKeys = {
  edSecret: Uint8Array
  edPublic: Uint8Array
  xSecret: Uint8Array
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.trim()
  if (clean.length % 2 !== 0) throw new Error('Invalid hex length')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

function deriveKey(shared: Uint8Array): Uint8Array {
  return hkdf(sha256, shared, new Uint8Array(0), INFO, 32)
}

export function createClientKeys(): ClientKeys {
  const edSecret = ed25519.utils.randomPrivateKey()
  const edPublic = ed25519.getPublicKey(edSecret)
  const xSecret = ed25519.utils.toMontgomerySecret(edSecret)
  return { edSecret, edPublic, xSecret }
}

export function encryptToModel(plain: string, modelEdPubHex: string): string {
  const modelX = ed25519.utils.toMontgomery(fromHex(modelEdPubHex))
  const eph = x25519.utils.randomPrivateKey()
  const key = deriveKey(x25519.getSharedSecret(eph, modelX))
  const nonce = crypto.getRandomValues(new Uint8Array(24))
  const ct = xchacha20poly1305(key, nonce).encrypt(new TextEncoder().encode(plain))
  const out = new Uint8Array(32 + 24 + ct.length)
  out.set(x25519.getPublicKey(eph), 0)
  out.set(nonce, 32)
  out.set(ct, 56)
  return toHex(out)
}

export function decryptFromModel(hex: string, clientXSecret: Uint8Array): string {
  const data = fromHex(hex)
  if (data.length < 56) throw new Error('Ciphertext too short')
  const key = deriveKey(x25519.getSharedSecret(clientXSecret, data.slice(0, 32)))
  const plain = xchacha20poly1305(key, data.slice(32, 56)).decrypt(data.slice(56))
  return new TextDecoder().decode(plain)
}

export function clientPubHex(keys: ClientKeys): string {
  return toHex(keys.edPublic)
}
