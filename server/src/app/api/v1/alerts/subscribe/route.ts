import { z } from "zod";
import { isSolanaAddress } from "@yield-ai-lp/core";
import { getDeps } from "@/lib/deps";
import { handle, json } from "@/lib/http";
import { readBody } from "@/lib/tx/schemas";
import { getStore, ALL_KINDS } from "@/lib/alerts/store";
import { DEFAULT_SETTINGS } from "@/lib/alerts/evaluate";
import { isExpoPushToken } from "@/lib/alerts/push";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    owner: z.string().refine(isSolanaAddress, "invalid owner"),
    expoPushToken: z.string().refine(isExpoPushToken, "invalid Expo push token"),
    settings: z
      .object({
        nearEdgeThreshold: z.number().min(0.05).max(0.9).optional(),
        pegDeviationPct: z.number().min(0.1).max(20).optional(),
        quietHours: z
          .object({ startHour: z.number().int().min(0).max(23), endHour: z.number().int().min(0).max(23), tzOffsetMinutes: z.number().int().min(-840).max(840) })
          .nullable()
          .optional(),
        kinds: z.array(z.enum(ALL_KINDS as [string, ...string[]])).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export async function POST(req: Request) {
  return handle(async () => {
    const deps = getDeps();
    const b = await readBody(req, Body);
    const settings = { ...DEFAULT_SETTINGS, ...(b.settings ?? {}) } as typeof DEFAULT_SETTINGS;
    await getStore(deps.env, deps.fetch).putSubscription({ owner: b.owner, expoPushToken: b.expoPushToken, settings, createdAt: deps.now().toISOString() });
    return json({ ok: true, owner: b.owner, settings, note: "Alerts check your positions every 5 minutes." });
  });
}
