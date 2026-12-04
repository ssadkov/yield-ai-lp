import { describe, expect, it } from "vitest";
import { body, makeHarness, params, POOL } from "./helpers";
import { POST as plan } from "@/app/api/v1/plan/route";
import { GET as getPool } from "@/app/api/v1/pools/[address]/route";
import { POST as claim } from "@/app/api/v1/tx/claim/route";
import { priceCheck, loadPoolContext } from "@/lib/pool";

/** Deterministic PRNG so the fuzz run is reproducible. */
function rng(seed: number) {
  let x = seed >>> 0;
  return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const SAMPLES: unknown[] = [0, -1, 1e-12, 1e30, Number.NaN, "100", "", null, true, [], {}, "x".repeat(300), 7, 10.5, -0, 1e9 + 1];

describe("/plan fuzzing", () => {
  it("never answers 500 for random inputs", async () => {
    makeHarness();
    const r = rng(42);
    const pick = () => SAMPLES[Math.floor(r() * SAMPLES.length)];
    const statuses = new Set<number>();
    for (let i = 0; i < 25; i += 1) {
      makeHarness(); // fresh rate-limit window and caches
      const b: Record<string, unknown> = { pool: r() < 0.8 ? POOL : pick() };
      for (const k of ["amountUsd", "amountA", "amountB", "widthPct", "targetDays", "windowDays", "slippageBps"]) if (r() < 0.5) b[k] = pick();
      const res = await plan(new Request("http://x", { method: "POST", body: JSON.stringify(b) }));
      statuses.add(res.status);
      expect([200, 400, 413, 422, 503]).toContain(res.status);
      const j = await body(res);
      if (res.status !== 200) expect(typeof j.error).toBe("string");
    }
    expect(statuses.has(400)).toBe(true);
  });
});

describe("stale-price guard", () => {
  it("on-chain vs CoinGecko price gap is reported; a large gap adds a risk line", async () => {
    const h = makeHarness();
    const ctx = await loadPoolContext(h.deps, POOL);
    const pc = priceCheck(ctx)!;
    expect(Math.abs(pc.gapPct)).toBeLessThan(5);
    const skewed = { ...ctx, price: ctx.price * 1.1 };
    expect(priceCheck(skewed)!.stale).toBe(true);
    const b = await body(await getPool(new Request("http://x"), params({ address: POOL })));
    expect(b.priceCheck.onchain).toBeGreaterThan(0);
  });
});

describe("rate limit", () => {
  it("returns 429 after the per-minute budget from one client", async () => {
    makeHarness();
    const req = () => new Request("http://x", { method: "POST", body: "{}", headers: { "x-forwarded-for": "203.0.113.9" } });
    let last = 0;
    for (let i = 0; i < 21; i += 1) last = (await claim(req())).status;
    expect(last).toBe(429);
    // another client is unaffected
    const other = await claim(new Request("http://x", { method: "POST", body: "{}", headers: { "x-forwarded-for": "203.0.113.10" } }));
    expect(other.status).toBe(400);
  });
});
