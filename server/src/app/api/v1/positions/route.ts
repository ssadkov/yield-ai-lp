import { getDeps } from "@/lib/deps";
import { handle, ok } from "@/lib/http";
import { assertAddress } from "@/lib/pool";
import { loadWalletPositions, viewPositions } from "@/lib/positions";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const deps = getDeps();
    const url = new URL(req.url);
    const owner = assertAddress(url.searchParams.get("owner"), "owner");
    const loaded = await loadWalletPositions(deps, owner);
    const { positions, sources } = await viewPositions(deps, owner, loaded);
    const totalUsd = positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0);
    return ok({ owner, positions, count: positions.length, totalUsd }, sources, deps.now());
  });
}
