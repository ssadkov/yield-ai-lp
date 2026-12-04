import { getDeps } from "@/lib/deps";
import { rateLimit } from "@/lib/rate-limit";
import { fail, handle, HttpError, json } from "@/lib/http";
import { allowanceFor, consume } from "@/lib/ai/credits";
import { checkStandardBody } from "@/lib/ai/policy";
import { allowedModels, PRIVACY_STANDARD, requireWallet } from "@/lib/ai/route-helpers";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * AI proxy (modelled on yield-ai-agent nearProxy/proxyPolicy): checks the session, the policy and
 * the allowance, adds the provider key and forwards. Message bodies are never logged or stored.
 * The assistant only proposes; it never builds or signs transactions (tools run in the app).
 */
export async function POST(req: Request) {
  return handle(async () => {
    rateLimit(req, "ai", 30);
    const deps = getDeps();
    const wallet = requireWallet(req, deps);
    const { baseUrl, apiKey } = deps.env.ai;
    const models = allowedModels(deps);
    if (!baseUrl || !apiKey || models.size === 0) throw new HttpError(503, "The AI provider is not configured on this server");
    const raw = await req.text();
    const policy = checkStandardBody(raw, models);
    if (!policy.ok) return fail(policy.status, policy.error);
    const allowance = await allowanceFor(deps, wallet);
    if (!allowance.allowed) {
      return fail(402, "Today's free AI requests are used up. Claiming LP fees with Yield AI LP earns more.", { allowance });
    }
    let upstream: Response;
    try {
      upstream = await deps.fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", accept: "application/json" },
        body: raw,
        signal: AbortSignal.timeout(55_000),
      });
    } catch {
      throw new HttpError(502, "AI provider unreachable");
    }
    if (!upstream.ok) {
      // Do not pass the provider's body through: it may echo the request.
      throw new HttpError(502, `AI provider error (HTTP ${upstream.status})`);
    }
    const out = (await upstream.json()) as { choices?: Array<{ message?: unknown; finish_reason?: unknown }>; usage?: unknown; model?: unknown };
    await consume(deps, wallet, allowance);
    return json({
      message: out.choices?.[0]?.message ?? null,
      finishReason: out.choices?.[0]?.finish_reason ?? null,
      usage: out.usage ?? null,
      model: out.model ?? null,
      privacy: PRIVACY_STANDARD,
      allowance: { ...allowance, usedToday: allowance.source === "free" ? allowance.usedToday + 1 : allowance.usedToday },
    });
  });
}
