import { getDeps } from "@/lib/deps";
import { handle, ok } from "@/lib/http";
import { assertAddress, loadPoolOverview, priceCheck, serialisePool } from "@/lib/pool";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ address: string }> }) {
  return handle(async () => {
    const deps = getDeps();
    const address = assertAddress((await ctx.params).address, "pool address");
    const o = await loadPoolOverview(deps, address);
    return ok(
      {
        pool: serialisePool(o.context),
        market: o.marketSummary,
        marketError: o.context.market.ok ? null : { reason: o.context.market.reason, message: o.context.market.message },
        guard: o.guard,
        priceCheck: priceCheck(o.context),
        crossCheck: o.crossCheck
          ? { label: "Orca API (cross-check only)", apr24hPct: o.crossCheck.apr24hPct, fees24hUsd: o.crossCheck.stats["24h"]?.fees ?? null, volume24hUsd: o.crossCheck.stats["24h"]?.volume ?? null, tvlUsd: o.crossCheck.tvlUsd }
          : null,
      },
      o.sources,
      deps.now()
    );
  });
}
