import { getDeps } from "@/lib/deps";
import { fail, handle, HttpError, ok } from "@/lib/http";
import { enrichRows, findPools, sortRows, type FinderSort } from "@/lib/finder";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const deps = getDeps();
    const url = new URL(req.url);
    const sortRaw = url.searchParams.get("sort") ?? "volume";
    if (!["volume", "tvl", "feeApr"].includes(sortRaw)) throw new HttpError(400, "sort must be volume, tvl or feeApr");
    const { result, mode } = await findPools(deps, url.searchParams.get("token"));
    if (!result.ok) {
      // CoinGecko is the data layer of the finder: say so instead of falling back to another source.
      return fail(503, `Pool finder needs CoinGecko: ${result.message}`, { coingecko: { reason: result.reason } });
    }
    const { rows, source } = await enrichRows(deps, result.data);
    return ok({ mode, pools: sortRows(rows, sortRaw as FinderSort), note: "Token safety checks run on the pool screen." }, [result.source, source], deps.now());
  });
}
