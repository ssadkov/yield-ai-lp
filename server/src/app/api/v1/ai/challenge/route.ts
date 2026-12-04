import { z } from "zod";
import { isSolanaAddress } from "@yield-ai-lp/core";
import { getDeps } from "@/lib/deps";
import { handle, json } from "@/lib/http";
import { readBody } from "@/lib/tx/schemas";
import { issueChallenge } from "@/lib/ai/session";
import { requireSecret, signInDomain } from "@/lib/ai/route-helpers";

export const dynamic = "force-dynamic";

const Body = z.object({ wallet: z.string().refine(isSolanaAddress, "invalid wallet") }).strict();

/** Fields (not text) for the sign-in message; the app builds the text itself (core ai/siws.ts). */
export async function POST(req: Request) {
  return handle(async () => {
    const secret = requireSecret();
    const b = await readBody(req, Body);
    return json(issueChallenge(secret, b.wallet, signInDomain(), getDeps().now().getTime()));
  });
}
