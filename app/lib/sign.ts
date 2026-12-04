import { generateKeyPair, getAddressFromPublicKey, signBytes } from '@solana/kit'
import { parseTransaction } from '@core/tx/inspect'

/** A one-time position mint keypair, created on the device; the secret key never leaves memory. */
export interface DeviceKey {
  address: string
  privateKey: CryptoKey
}

export async function generateDeviceKey(): Promise<DeviceKey> {
  const pair = await generateKeyPair()
  return { address: await getAddressFromPublicKey(pair.publicKey), privateKey: pair.privateKey }
}

/** Put the device key's signature into its slot; the wallet adds the owner's signature after. */
export async function partialSign(wire: Uint8Array, key: DeviceKey): Promise<Uint8Array> {
  const parsed = parseTransaction(wire)
  const idx = parsed.signers.indexOf(key.address)
  if (idx < 0) return wire
  const sig = await signBytes(key.privateKey, parsed.message)
  const out = wire.slice()
  // compact-u16 signature count is one byte for < 128 signatures
  out.set(sig, 1 + 64 * idx)
  return out
}

/** The wallet must return the same message we checked, with every required signature filled in. */
export function assertSignedAsChecked(checked: Uint8Array, signed: Uint8Array): void {
  const a = parseTransaction(checked)
  const b = parseTransaction(signed)
  if (a.message.length !== b.message.length || a.message.some((x, i) => x !== b.message[i])) {
    throw new Error('The wallet changed the transaction. Nothing was sent.')
  }
  for (let i = 0; i < b.numRequiredSignatures; i += 1) {
    const sig = signed.subarray(1 + 64 * i, 1 + 64 * (i + 1))
    if (sig.every((x) => x === 0)) throw new Error('A required signature is missing. Nothing was sent.')
  }
}

/** First signature = transaction id (base58). */
export function txIdOf(signed: Uint8Array): string {
  const sig = signed.subarray(1, 65)
  return base58(sig)
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function base58(bytes: Uint8Array): string {
  let zeros = 0
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1
  let n = 0n
  for (const b of bytes) n = (n << 8n) + BigInt(b)
  let s = ''
  while (n > 0n) {
    s = ALPHABET[Number(n % 58n)] + s
    n /= 58n
  }
  return '1'.repeat(zeros) + s
}
