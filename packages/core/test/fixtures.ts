import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../fixtures");

export function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, name), "utf8")) as T;
}

export function fixtureAccount(name: string): { owner: string; data: Uint8Array } {
  const j = fixture<{ result: { value: { owner: string; data: [string, string] } } }>(name);
  return { owner: j.result.value.owner, data: new Uint8Array(Buffer.from(j.result.value.data[0], "base64")) };
}

/** fetch stub: first route whose substring matches the URL answers. Records calls. */
export function routeFetch(routes: Array<[string | RegExp, () => { status?: number; body: unknown; headers?: Record<string, string> }]>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    for (const [m, h] of routes) {
      if (typeof m === "string" ? url.includes(m) : m.test(url)) {
        const r = h();
        return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json", ...(r.headers ?? {}) } });
      }
    }
    return new Response(JSON.stringify({ error: "no route" }), { status: 404 });
  }) as typeof fetch;
  return { fetch: fn, calls };
}

export const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const POOL = "HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM";
