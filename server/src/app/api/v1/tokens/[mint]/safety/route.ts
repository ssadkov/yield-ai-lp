import { getDeps } from "@/lib/deps";
import { handle, ok } from "@/lib/http";
import { assertAddress, loadMints, loadTokenSafety } from "@/lib/pool";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ mint: string }> }) {
  return handle(async () => {
    const deps = getDeps();
    const mint = assertAddress((await ctx.params).mint, "mint");
    const mints = await loadMints(deps, [mint]);
    const { safety, sources } = await loadTokenSafety(deps, mint, mints[mint] ?? null);
    return ok({ safety, onchain: mints[mint] ? { programId: mints[mint]!.programId, decimals: mints[mint]!.decimals, extensions: mints[mint]!.extensions } : null }, sources, deps.now());
  });
}
