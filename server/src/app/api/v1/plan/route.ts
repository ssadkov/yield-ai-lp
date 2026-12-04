import { getDeps } from "@/lib/deps";
import { rateLimit } from "@/lib/rate-limit";
import { handle, HttpError, ok } from "@/lib/http";
import { buildPlan, parsePlanInput } from "@/lib/plan";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handle(async () => {
    rateLimit(req, "plan", 30);
    const deps = getDeps();
    const raw = await req.text();
    if (raw.length > 10_000) throw new HttpError(413, "Body too large");
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new HttpError(400, "Body must be JSON");
    }
    const input = parsePlanInput(body);
    const { body: plan, sources } = await buildPlan(deps, input);
    return ok({ plan }, sources, deps.now());
  });
}
