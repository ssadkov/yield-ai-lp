import { getDeps } from "@/lib/deps";
import { rateLimit } from "@/lib/rate-limit";
import { handle, json } from "@/lib/http";
import { buildClaim } from "@/lib/tx/actions";
import { ClaimBody, readBody } from "@/lib/tx/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handle(async () => {
    rateLimit(req, "tx", 20);
    const b = await readBody(req, ClaimBody);
    return json(await buildClaim(getDeps(), b.owner, b.positionMint));
  });
}
