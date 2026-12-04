import { getDeps } from "@/lib/deps";
import { rateLimit } from "@/lib/rate-limit";
import { handle, json } from "@/lib/http";
import { buildOpen } from "@/lib/tx/actions";
import { OpenBody, readBody } from "@/lib/tx/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handle(async () => {
    rateLimit(req, "tx", 20);
    const b = await readBody(req, OpenBody);
    return json(
      await buildOpen(getDeps(), {
        owner: b.owner,
        pool: b.pool,
        positionMint: b.positionMint,
        tickLower: b.tickLower,
        tickUpper: b.tickUpper,
        tokenMaxA: BigInt(b.tokenMaxA),
        tokenMaxB: BigInt(b.tokenMaxB),
        singleToken: b.singleToken,
        slippageBps: b.slippageBps,
      })
    );
  });
}
