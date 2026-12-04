import { getDeps } from "@/lib/deps";
import { fail, handle, ok } from "@/lib/http";
import { enrichRows } from "@/lib/finder";
import { TTL } from "@/lib/cache";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const deps = getDeps();
    const r = await deps.cache.memo("cg:trending", TTL.lists, () => deps.cg.trendingPools("24h"), (x) => x.ok);
    if (!r.ok) return fail(503, `Trending pools need CoinGecko: ${r.message}`, { coingecko: { reason: r.reason } });
    const { rows, source } = await enrichRows(deps, r.data);
    return ok({ pools: rows, note: "Trending Solana pools on CoinGecko, filtered to Orca." }, [r.source, source], deps.now());
  });
}
