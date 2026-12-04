/**
 * Wallet sign-in for the AI assistant, stateless.
 *
 * Adapted from github.com/ssadkov/yield-ai-agent `src/lib/credits/session.ts` (MIT, © 2026 Yield AI,
 * commit 63c984e5). Changes: Solana only; Ed25519 verification with Node's crypto instead of
 * @noble/curves; domain from env; header name.
 *
 * 1. The server issues a challenge: wallet, nonce, issue/expiry times and an HMAC (SESSION_SECRET).
 * 2. The app builds the sign-in text from those fields (core `ai/siws.ts`); the wallet signs it.
 * 3. The server rebuilds the text, checks HMAC, expiry and signature, and issues a session token.
 */
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from "node:crypto";
import { base58Decode, isSolanaAddress, SIGN_IN_TTL_MS, signInFieldsError, signInMessage } from "@yield-ai-lp/core";

export const SESSION_HEADER = "x-ylp-session";
const SESSION_TTL_MS = 24 * 60 * 60_000;

export function sessionSecret(env: Record<string, string | undefined> = process.env): string | null {
  const v = env.SESSION_SECRET?.trim();
  return v && v.length >= 32 ? v : null;
}

function mac(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function macMatches(secret: string, payload: string, tag: string): boolean {
  const a = Buffer.from(mac(secret, payload));
  const b = Buffer.from(tag);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface Challenge {
  wallet: string;
  domain: string;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  tag: string;
}

const payloadOf = (c: Omit<Challenge, "tag">) => `challenge|ylp1|${c.wallet}|${c.domain}|${c.nonce}|${c.issuedAt}|${c.expiresAt}`;

export function issueChallenge(secret: string, wallet: string, domain: string, now = Date.now()): Challenge {
  const fields = { wallet, domain, nonce: randomBytes(16).toString("hex"), issuedAt: now, expiresAt: now + SIGN_IN_TTL_MS };
  return { ...fields, tag: mac(secret, payloadOf(fields)) };
}

/** Ed25519 signature check with a raw 32-byte public key. */
export function ed25519Verify(message: Uint8Array, signature: Uint8Array, publicKey: Uint8Array): boolean {
  if (signature.length !== 64 || publicKey.length !== 32) return false;
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(publicKey).toString("base64url") }, format: "jwk" });
  return verify(null, message, key, signature);
}

export function verifyChallenge(
  secret: string,
  input: Challenge & { signature: string },
  now = Date.now()
): { ok: true; token: string; expiresAt: number } | { ok: false; error: string } {
  if (!isSolanaAddress(input.wallet)) return { ok: false, error: "Invalid wallet" };
  const fieldError = signInFieldsError(input, now);
  if (fieldError) return { ok: false, error: fieldError };
  if (!macMatches(secret, payloadOf(input), input.tag)) return { ok: false, error: "Challenge was not issued here" };
  const sig = new Uint8Array(Buffer.from(input.signature, "base64"));
  const ok = ed25519Verify(new TextEncoder().encode(signInMessage(input)), sig, base58Decode(input.wallet));
  if (!ok) return { ok: false, error: "Signature does not match the wallet" };
  const expiresAt = now + SESSION_TTL_MS;
  return { ok: true, token: `${input.wallet}.${expiresAt}.${mac(secret, `session|${input.wallet}|${expiresAt}`)}`, expiresAt };
}

/** Wallet behind a session token, or null when missing, forged or expired. */
export function walletFromSession(secret: string, token: string | null, now = Date.now()): string | null {
  if (!token) return null;
  const [wallet, exp, tag] = token.split(".");
  const expiresAt = Number(exp);
  if (!wallet || !tag || !Number.isFinite(expiresAt) || expiresAt < now) return null;
  try {
    return macMatches(secret, `session|${wallet}|${expiresAt}`, tag) ? wallet : null;
  } catch {
    return null;
  }
}
