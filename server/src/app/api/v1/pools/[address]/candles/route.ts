import { getDeps } from "@/lib/deps";
import { handle, HttpError, ok } from "@/lib/http";
import { assertAddress, loadWhirlpool } from "@/lib/pool";
import { loadHistory, parseWindow } from "@/lib/history";

export const dynamic = "force-dynamic";

/** Candles for the price chart (CoinGecko OHLCV, priced as token A in token B). */
export async function GET(req: Request, ctx: { params: Promise<{ address: string }> }) {
  return handle(async () => {
    const deps = getDeps();
    const address = assertAddress((await ctx.params).address, "pool address");
    const url = new URL(req.url);
    const interval = url.searchParams.get("interval") ?? "hour";
    if (interval !== "hour" && interval !== "day") throw new HttpError(400, "interval must be hour or day");
    const w = await loadWhirlpool(deps, address);
    const h = await loadHistory(deps, address, w.tokenMintA, interval, parseWindow(url.searchParams.get("window"), "7d"));
    return ok({ pool: address, interval, candles: h.candles }, [h.source], deps.now());
  });
}
