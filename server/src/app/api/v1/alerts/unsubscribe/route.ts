import { z } from "zod";
import { isSolanaAddress } from "@yield-ai-lp/core";
import { getDeps } from "@/lib/deps";
import { handle, json } from "@/lib/http";
import { readBody } from "@/lib/tx/schemas";
import { getStore } from "@/lib/alerts/store";
import { isExpoPushToken } from "@/lib/alerts/push";

export const dynamic = "force-dynamic";

/** Requires the device's own push token, so only that device can remove its subscription. */
const Body = z.object({ owner: z.string().refine(isSolanaAddress), expoPushToken: z.string().refine(isExpoPushToken) }).strict();

export async function POST(req: Request) {
  return handle(async () => {
    const deps = getDeps();
    const b = await readBody(req, Body);
    const removed = await getStore(deps.env, deps.fetch).deleteSubscription(b.owner, b.expoPushToken);
    return json({ ok: true, removed });
  });
}
