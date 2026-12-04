import { getDeps } from "@/lib/deps";
import { handle, HttpError, ok } from "@/lib/http";
import { assertAddress, loadWhirlpool } from "@/lib/pool";
import { loadHistory, parseWindow, volatilitySummary } from "@/lib/history";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ address: string }> }) {
  return handle(async () => {
    const deps = getDeps();
    const address = assertAddress((await ctx.params).address, "pool address");
    const url = new URL(req.url);
    const interval = url.searchParams.get("interval") ?? "hour";
    if (interval !== "hour" && interval !== "day" && interval !== "minute") throw new HttpError(400, "interval must be minute, hour or day");
    const windowS = parseWindow(url.searchParams.get("window"), interval === "minute" ? "12h" : "30d");
    const w = await loadWhirlpool(deps, address);
    const h = await loadHistory(deps, address, w.tokenMintA, interval, windowS);
    return ok({ pool: address, volatility: volatilitySummary(h) }, [h.source], deps.now());
  });
}
