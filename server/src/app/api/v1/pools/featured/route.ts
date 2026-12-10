import { FEATURED_POOLS } from "@yield-ai-lp/core";
import { getDeps } from "@/lib/deps";
import { fail, handle, ok } from "@/lib/http";
import { enrichRows } from "@/lib/finder";
import { TTL } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** Home-screen pools before a wallet connects: one CoinGecko multi-pool call, in the configured order. */
export async function GET() {
  return handle(async () => {
    const deps = getDeps();
    const addresses = FEATURED_POOLS.map((p) => p.address);
    const r = await deps.cache.memo("cg:featured", TTL.lists, () => deps.cg.poolsMulti(addresses), (x) => x.ok);
    if (!r.ok) return fail(503, `Featured pools need CoinGecko: ${r.message}`, { coingecko: { reason: r.reason } });
    const { rows, source } = await enrichRows(deps, r.data);
    const byAddress = new Map(rows.map((row) => [row.address, row]));
    const pools = FEATURED_POOLS.flatMap((f) => {
      const row = byAddress.get(f.address);
      return row ? [{ ...row, kind: f.kind, blurb: f.blurb }] : [];
    });
    return ok(
      { pools, note: "Fee APR = 24 h volume × fee rate × 365 ÷ TVL, the whole pool's average; a position's own APR depends on its range." },
      [r.source, source],
      deps.now(),
    );
  });
}
