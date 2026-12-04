import { getDeps } from "@/lib/deps";
import { feeActive } from "@/lib/env";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const d = getDeps();
  return json({
    ok: true,
    service: "yield-ai-lp-server",
    asOf: d.now().toISOString(),
    coingeckoPlan: d.cg.plan,
    orcaApiEnabled: d.env.orcaApiEnabled,
    fee: { active: feeActive(d.env), bps: d.env.feeBps, recipient: d.env.feeRecipient },
    sources: [],
  });
}
