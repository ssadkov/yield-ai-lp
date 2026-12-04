/**
 * Sign-in message for the AI assistant, built the same way by the app and the server.
 *
 * Copied and adapted from github.com/ssadkov/yield-ai-agent `src/lib/credits/siws.ts`
 * (MIT, © 2026 Yield AI, commit 63c984e5). Changes: statement and URI path for Yield AI LP;
 * pure (no Node or browser APIs) so React Native can import it.
 *
 * The app builds the text itself from fields it validates; it never signs text the server sends,
 * so a compromised server cannot get a signature over anything but a sign-in for this wallet.
 */

export const SIWS_STATEMENT = "Sign in to the Yield AI LP assistant. This does not move funds or approve a transaction.";
export const SIGN_IN_TTL_MS = 10 * 60_000;

export interface SignInFields {
  /** e.g. `yieldai.app` */
  domain: string;
  wallet: string;
  /** 32 hex characters from the server. */
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

const NONCE = /^[0-9a-f]{32}$/;
const DOMAIN = /^[a-z0-9.-]+(:\d{1,5})?$/;

/** Reject fields the app should not sign, whoever sent them. */
export function signInFieldsError(fields: SignInFields, now = Date.now()): string | null {
  if (!DOMAIN.test(fields.domain)) return "Invalid sign-in domain";
  if (!NONCE.test(fields.nonce)) return "Invalid sign-in nonce";
  if (!Number.isFinite(fields.issuedAt) || !Number.isFinite(fields.expiresAt)) return "Invalid sign-in time";
  if (fields.expiresAt <= fields.issuedAt || fields.expiresAt - fields.issuedAt > SIGN_IN_TTL_MS) return "Invalid sign-in lifetime";
  if (fields.expiresAt < now) return "Sign-in challenge expired";
  return null;
}

export function signInMessage(fields: SignInFields): string {
  return [
    `${fields.domain} wants you to sign in with your Solana account:`,
    fields.wallet,
    "",
    SIWS_STATEMENT,
    "",
    `URI: https://${fields.domain}/lp`,
    "Version: 1",
    `Nonce: ${fields.nonce}`,
    `Issued At: ${new Date(fields.issuedAt).toISOString()}`,
    `Expiration Time: ${new Date(fields.expiresAt).toISOString()}`,
  ].join("\n");
}
