import { getDeps } from "@/lib/deps";
import { handle, json } from "@/lib/http";
import { buildRebalance } from "@/lib/tx/actions";
import { readBody, RebalanceBody } from "@/lib/tx/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handle(async () => {
    const b = await readBody(req, RebalanceBody);
    return json(await buildRebalance(getDeps(), b));
  });
}
