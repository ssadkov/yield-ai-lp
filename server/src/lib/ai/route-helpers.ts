import type { Deps } from "../deps";
import { HttpError } from "../http";
import { SESSION_HEADER, sessionSecret, walletFromSession } from "./session";

export function requireSecret(): string {
  const s = sessionSecret();
  if (!s) throw new HttpError(503, "AI sign-in is not configured (SESSION_SECRET)");
  return s;
}

export function requireWallet(req: Request, deps: Deps): string {
  const secret = requireSecret();
  const wallet = walletFromSession(secret, req.headers.get(SESSION_HEADER), deps.now().getTime());
  if (!wallet) throw new HttpError(401, "Sign in with your wallet first");
  return wallet;
}

export function signInDomain(): string {
  return (process.env.SIGN_IN_DOMAIN ?? "yieldai.app").trim().toLowerCase();
}

export function allowedModels(deps: Deps): Set<string> {
  return new Set((deps.env.ai.model ?? "").split(",").map((m) => m.trim()).filter(Boolean));
}

export const PRIVACY_STANDARD = {
  mode: "standard",
  e2ee: false,
  text: "Standard mode: not end-to-end encrypted. The Yield AI LP server forwards your messages to the AI provider and does not store or log them, but both could read them.",
} as const;
