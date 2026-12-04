import { getDeps } from "@/lib/deps";
import { rateLimit } from "@/lib/rate-limit";
import { handle, json } from "@/lib/http";
import { buildClose } from "@/lib/tx/actions";
import { CloseBody, readBody } from "@/lib/tx/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handle(async () => {
    rateLimit(req, "tx", 20);
    const b = await readBody(req, CloseBody);
    return json(await buildClose(getDeps(), b.owner, b.positionMint, b.slippageBps));
  });
}
