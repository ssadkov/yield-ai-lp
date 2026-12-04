import { z } from "zod";
import { getDeps } from "@/lib/deps";
import { fail, handle, json } from "@/lib/http";
import { readBody } from "@/lib/tx/schemas";
import { verifyChallenge } from "@/lib/ai/session";
import { requireSecret } from "@/lib/ai/route-helpers";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    wallet: z.string(),
    domain: z.string(),
    nonce: z.string(),
    issuedAt: z.number(),
    expiresAt: z.number(),
    tag: z.string(),
    /** base64 Ed25519 signature over the sign-in text */
    signature: z.string().max(200),
  })
  .strict();

export async function POST(req: Request) {
  return handle(async () => {
    const secret = requireSecret();
    const b = await readBody(req, Body);
    const r = verifyChallenge(secret, b, getDeps().now().getTime());
    if (!r.ok) return fail(401, r.error);
    return json({ token: r.token, expiresAt: r.expiresAt });
  });
}
