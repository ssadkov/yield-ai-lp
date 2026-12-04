import { getDeps } from "@/lib/deps";
import { handle, ok } from "@/lib/http";
import { assertAddress } from "@/lib/pool";
import { positionInsight } from "@/lib/insight";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ mint: string }> }) {
  return handle(async () => {
    const deps = getDeps();
    const mint = assertAddress((await ctx.params).mint, "position mint");
    const owner = assertAddress(new URL(req.url).searchParams.get("owner"), "owner");
    const r = await positionInsight(deps, owner, mint);
    return ok(r.body, r.sources, deps.now());
  });
}
