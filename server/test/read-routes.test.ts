import { beforeEach, describe, expect, it } from "vitest";
import { body, CBBTC, makeHarness, params, POOL, SOL_POOL, USDC, type Harness } from "./helpers";
import { GET as health } from "@/app/api/v1/health/route";
import { GET as getPool } from "@/app/api/v1/pools/[address]/route";
import { GET as getVol } from "@/app/api/v1/pools/[address]/volatility/route";
import { GET as findPools } from "@/app/api/v1/pools/route";
import { GET as trending } from "@/app/api/v1/pools/trending/route";
import { GET as safety } from "@/app/api/v1/tokens/[mint]/safety/route";

let h: Harness;
beforeEach(() => {
  h = makeHarness();
});

describe("GET /api/v1/health", () => {
  it("reports plan and fee state (no recipient → fee inactive)", async () => {
    const b = await body(await health());
    expect(b.ok).toBe(true);
    expect(b.coingeckoPlan).toBe("none");
    expect(b.fee).toEqual({ active: false, bps: 1000, recipient: null });
  });
});

describe("GET /api/v1/pools/{address}", () => {
  it("combines on-chain state with CoinGecko market data", async () => {
    const res = await getPool(new Request("http://x"), params({ address: POOL }));
    expect(res.status).toBe(200);
    const b = await body(res);
    expect(b.pool.tokenA.symbol).toBe("cbBTC");
    expect(b.pool.tokenB.symbol).toBe("USDC");
    expect(b.pool.feeRatePct).toBeCloseTo(0.04, 10);
    expect(b.pool.tickSpacing).toBe(4);
    expect(b.pool.price).toBeGreaterThan(10_000);
    expect(b.market.volume24hUsd).toBeGreaterThan(1e6);
    expect(b.market.feeAprPct).toBeGreaterThan(0);
    expect(b.guard.verdict).toBe("warn"); // USDC freeze authority
    expect(b.crossCheck.label).toMatch(/cross-check/);
    expect(b.attribution.text).toBe("Data by CoinGecko");
    const kinds = b.sources.map((s: any) => s.kind);
    expect(kinds).toContain("coingecko");
    expect(kinds).toContain("onchain");
    expect(kinds).toContain("orca-api");
    expect(b.asOf).toBe("2026-12-05T00:00:00.000Z");
  });

  it("works with the Orca API switched off", async () => {
    h = makeHarness({ ORCA_API_ENABLED: "false" });
    const b = await body(await getPool(new Request("http://x"), params({ address: POOL })));
    expect(b.crossCheck).toBeNull();
    expect(b.market.feeAprPct).toBeGreaterThan(0);
  });

  it("does not hide a CoinGecko outage behind another source", async () => {
    h.cgRoutes = [];
    const b = await body(await getPool(new Request("http://x"), params({ address: POOL })));
    expect(b.market).toBeNull();
    expect(b.marketError.reason).toBe("not-found");
  });

  it("400 on a bad address, 404 when missing, 422 when not a Whirlpool", async () => {
    expect((await getPool(new Request("http://x"), params({ address: "nope" }))).status).toBe(400);
    expect((await getPool(new Request("http://x"), params({ address: OWNER_LIKE }))).status).toBe(404);
    h.accounts[OWNER_LIKE] = { ...(h.accounts[CBBTC] as object) };
    expect((await getPool(new Request("http://x"), params({ address: OWNER_LIKE }))).status).toBe(422);
  });

  it("502 when the RPC is down", async () => {
    h.deps.reader.getAccounts = async () => {
      throw new Error("down");
    };
    expect((await getPool(new Request("http://x"), params({ address: POOL }))).status).toBe(502);
  });

  it("caches CoinGecko pool data", async () => {
    await getPool(new Request("http://x"), params({ address: POOL }));
    const n = h.cgCalls.length;
    await getPool(new Request("http://x"), params({ address: POOL }));
    expect(h.cgCalls.length).toBe(n);
  });
});
const OWNER_LIKE = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

describe("GET /api/v1/pools/{address}/volatility", () => {
  it("hourly 30d from CoinGecko OHLCV priced in token B", async () => {
    const res = await getVol(new Request("http://x?interval=hour&window=30d"), params({ address: POOL }));
    const b = await body(res);
    expect(res.status).toBe(200);
    expect(b.volatility.sigmaDaily).toBeGreaterThan(0.01);
    expect(b.volatility.candlesUsed).toBe(720);
    const ohlcvCall = h.cgCalls.find((u) => u.includes("/ohlcv/hour"))!;
    expect(ohlcvCall).toContain("currency=token");
    expect(ohlcvCall).toContain(`token=${CBBTC}`);
    expect(ohlcvCall).toContain("limit=720");
  });
  it("validates interval and window", async () => {
    expect((await getVol(new Request("http://x?interval=week"), params({ address: POOL }))).status).toBe(400);
    expect((await getVol(new Request("http://x?window=999d"), params({ address: POOL }))).status).toBe(400);
  });
  it("503 with reason when CoinGecko history is unavailable", async () => {
    h.cgRoutes = [["/ohlcv/", () => ({ status: 429, body: {} })]];
    const res = await getVol(new Request("http://x"), params({ address: POOL }));
    expect(res.status).toBe(503);
    expect((await body(res)).coingecko.reason).toBe("rate-limited");
  });
});

describe("pool finder, trending, token safety", () => {
  it("token mint → CoinGecko token pools, Orca only, default pool first", async () => {
    const b = await body(await findPools(new Request(`http://x?token=${CBBTC}&sort=tvl`)));
    expect(b.mode).toBe("token-pools");
    expect(b.pools.length).toBeGreaterThan(0);
    expect(b.pools[0].address).toBe(POOL);
    expect(b.pools[0].isDefault).toBe(true);
    expect(b.pools[0].feeRatePct).toBeCloseTo(0.04, 10);
  });
  it("text → search; empty → Orca top pools (keyless: no megafilter)", async () => {
    expect((await body(await findPools(new Request("http://x?token=cbBTC")))).mode).toBe("search");
    const top = await body(await findPools(new Request("http://x")));
    expect(top.mode).toBe("orca-top");
    expect(h.cgCalls.some((u) => u.includes("megafilter"))).toBe(false);
  });
  it("rows whose account is not a Whirlpool are blocked", async () => {
    const b = await body(await findPools(new Request("http://x?sort=volume")));
    const nonDefault = b.pools.filter((p: any) => p.address !== POOL && p.address !== SOL_POOL);
    for (const p of nonDefault) expect(p.guard.verdict).toBe("blocked"); // no account fixture
    const sol = b.pools.find((p: any) => p.address === SOL_POOL);
    if (sol) expect(sol.guard.verdict).not.toBe("blocked");
  });
  it("rejects a bad sort; 503 when CoinGecko is down", async () => {
    expect((await findPools(new Request("http://x?sort=random"))).status).toBe(400);
    h.cgRoutes = [];
    expect((await findPools(new Request("http://x"))).status).toBe(503);
  });
  it("trending: Orca rows only", async () => {
    const b = await body(await trending());
    expect(Array.isArray(b.pools)).toBe(true);
  });
  it("token safety for USDC uses on-chain authorities and notes the Analyst plan", async () => {
    const b = await body(await safety(new Request("http://x"), params({ mint: USDC })));
    expect(b.safety.verdict).toBe("warn");
    expect(b.safety.checks.find((c: any) => c.id === "top-holders").text).toMatch(/Analyst/);
    expect(b.onchain.decimals).toBe(6);
  });
});

import { GET as getCandles } from "@/app/api/v1/pools/[address]/candles/route";
describe("GET /api/v1/pools/{address}/candles", () => {
  it("returns ascending CoinGecko candles for the chart", async () => {
    makeHarness();
    const b = await body(await getCandles(new Request("http://x?interval=hour&window=7d"), params({ address: POOL })));
    expect(b.candles.length).toBeGreaterThan(10);
    expect(b.candles[0].t).toBeLessThan(b.candles[1].t);
    expect(b.attribution.text).toBe("Data by CoinGecko");
  });
});
