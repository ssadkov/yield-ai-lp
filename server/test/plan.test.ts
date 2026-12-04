import { beforeEach, describe, expect, it } from "vitest";
import { body, KMNO_POOL, makeHarness, POOL, SOL_POOL, type Harness } from "./helpers";
import { POST as plan } from "@/app/api/v1/plan/route";

let h: Harness;
beforeEach(() => {
  h = makeHarness();
});
const req = (b: unknown) => new Request("http://x/api/v1/plan", { method: "POST", body: typeof b === "string" ? b : JSON.stringify(b) });

describe("POST /api/v1/plan", () => {
  it("cbBTC/USDC, $1000, target 7 days", async () => {
    const res = await plan(req({ pool: POOL, amountUsd: 1000, targetDays: 7 }));
    expect(res.status).toBe(200);
    const { plan: p, sources, attribution } = await body(res);
    expect(p.range.tickLower % 4).toBe(0);
    expect(p.range.lowerPrice).toBeLessThan(p.pool.price);
    expect(p.range.upperPrice).toBeGreaterThan(p.pool.price);
    expect(p.expectedDaysInRange.days).toBeGreaterThan(6.5);
    expect(p.expectedDaysInRange.days).toBeLessThan(8);
    expect(p.deposit.valueUsd).toBeGreaterThan(990);
    expect(p.fees.feesPerDayUsd).toBeGreaterThan(0);
    expect(p.fees.label).toBe("estimate");
    expect(p.backtest.hours).toBe(720);
    expect(p.scenarios.scenarios).toHaveLength(6);
    expect(p.risk[0]).toMatch(/100 % cbBTC/);
    expect(p.risk[1]).toMatch(/100 % USDC/);
    expect(p.guard.verdict).not.toBe("blocked");
    expect(sources.some((s: any) => s.kind === "estimate")).toBe(true);
    expect(attribution.text).toBe("Data by CoinGecko");
  });

  it("width mode ±10 %", async () => {
    const { plan: p } = await body(await plan(req({ pool: POOL, amountUsd: 500, widthPct: 10 })));
    expect(p.input.mode).toBe("width");
    expect(p.range.upperPct).toBeGreaterThanOrEqual(9.99);
    expect(p.range.upperPct).toBeLessThan(10.2);
  });

  it("works for a non-BTC pool (SOL/USDC) with token amounts", async () => {
    const res = await plan(req({ pool: SOL_POOL, amountB: 200, widthPct: 15 }));
    const b = await body(res);
    expect(res.status).toBe(200);
    expect(b.plan.pool.tokenA.symbol).toBe("SOL");
    expect(b.plan.risk[0]).toMatch(/100 % SOL/);
    expect(b.plan.deposit.amountB).toBeLessThanOrEqual(200);
  });

  it("works for a long-tail pair (KMNO/USDC, tick spacing 1, fee 0.01 %)", async () => {
    const res = await plan(req({ pool: KMNO_POOL, amountUsd: 250, targetDays: 3 }));
    const b = await body(res);
    expect(res.status).toBe(200);
    expect(b.plan.pool.tokenA.symbol).toBe("KMNO");
    expect(b.plan.pool.tickSpacing).toBe(1);
    expect(b.plan.pool.feeRatePct).toBeCloseTo(0.01, 10);
    expect(b.plan.risk.join(" ")).toMatch(/100 % KMNO/);
    expect(b.plan.guard.tokens.find((t: any) => t.symbol === "KMNO")).toBeTruthy();
    expect(b.plan.backtest.hours).toBe(720);
  });

  it("validates input", async () => {
    for (const bad of [
      "not json",
      {},
      { pool: "x", amountUsd: 1 },
      { pool: POOL },
      { pool: POOL, amountUsd: -5 },
      { pool: POOL, amountUsd: 1, widthPct: 5, targetDays: 3 },
      { pool: POOL, amountUsd: 1, widthPct: 0 },
      { pool: POOL, amountUsd: 1, extra: true },
      { pool: POOL, amountUsd: Number.MAX_VALUE },
      { pool: POOL, amountUsd: "100" },
    ]) {
      const res = await plan(req(bad));
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    expect((await plan(req("x".repeat(20_000)))).status).toBe(413);
  });

  it("refuses pools that fail the guard (low TVL)", async () => {
    h = makeHarness({ POOL_MIN_TVL_USD: "1000000000" });
    const res = await plan(req({ pool: POOL, amountUsd: 1000 }));
    expect(res.status).toBe(422);
    expect((await body(res)).guard.verdict).toBe("blocked");
  });

  it("breaks visibly when CoinGecko is unavailable", async () => {
    h.cgRoutes = [];
    const res = await plan(req({ pool: POOL, amountUsd: 1000 }));
    expect(res.status).toBe(503);
  });
});
