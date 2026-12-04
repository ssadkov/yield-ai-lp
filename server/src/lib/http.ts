import { COINGECKO_ATTRIBUTION, type Source } from "@yield-ai-lp/core";

export interface ApiMeta {
  sources: Source[];
  asOf: string;
  attribution?: typeof COINGECKO_ATTRIBUTION;
}

function replacer(_k: string, v: unknown) {
  return typeof v === "bigint" ? v.toString() : v;
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body, replacer), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

/** Success envelope: every response carries sources[] and asOf; attribution when CoinGecko data is in it. */
export function ok(body: Record<string, unknown>, sources: Source[], now: Date, status = 200): Response {
  const hasCg = sources.some((s) => s.kind === "coingecko");
  return json({ ...body, sources, asOf: now.toISOString(), ...(hasCg ? { attribution: COINGECKO_ATTRIBUTION } : {}) }, status);
}

export class HttpError extends Error {
  constructor(public readonly status: number, message: string, public readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export function fail(status: number, error: string, extra: Record<string, unknown> = {}): Response {
  return json({ error, ...extra }, status);
}

/** Wrap a handler: HttpError → its status; anything else → 500 with a generic message (no internals). */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) return fail(err.status, err.message, err.extra);
    console.error("[api] unhandled error:", err instanceof Error ? err.message : "unknown");
    return fail(500, "Internal error");
  }
}
