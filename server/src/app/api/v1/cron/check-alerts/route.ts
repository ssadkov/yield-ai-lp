import { timingSafeEqual } from "node:crypto";
import { getDeps } from "@/lib/deps";
import { fail, handle, json } from "@/lib/http";
import { getStore } from "@/lib/alerts/store";
import { runAlerts } from "@/lib/alerts/run";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(header: string | null, secret: string): boolean {
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request) {
  return handle(async () => {
    const deps = getDeps();
    if (!deps.env.cronSecret || deps.env.cronSecret === "change-me") return fail(503, "CRON_SECRET is not configured");
    if (!authorised(req.headers.get("authorization"), deps.env.cronSecret)) return fail(401, "Unauthorized");
    const summary = await runAlerts(deps, getStore(deps.env, deps.fetch));
    return json({ ok: true, asOf: deps.now().toISOString(), ...summary });
  });
}
