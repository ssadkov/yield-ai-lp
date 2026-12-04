import { getDeps } from "@/lib/deps";
import { handle, json } from "@/lib/http";
import { allowanceFor } from "@/lib/ai/credits";
import { allowedModels, PRIVACY_STANDARD, requireWallet } from "@/lib/ai/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const deps = getDeps();
    const wallet = requireWallet(req, deps);
    const allowance = await allowanceFor(deps, wallet);
    const models = [...allowedModels(deps)];
    return json({
      wallet,
      allowance,
      provider: { configured: !!(deps.env.ai.baseUrl && deps.env.ai.apiKey && models.length), kind: deps.env.ai.provider, model: models[0] ?? null },
      privacy: PRIVACY_STANDARD,
      feeRecipient: deps.env.feeRecipient,
    });
  });
}
