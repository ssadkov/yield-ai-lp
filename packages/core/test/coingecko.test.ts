import { describe, expect, it } from "vitest";
import { CoinGeckoClient, coinGeckoConfigFromEnv, GECKOTERMINAL_BASE, COINGECKO_PRO_BASE, parseOrcaPool, fetchOrcaPoolStats } from "../src/index.js";
import { CBBTC, fixture, POOL, routeFetch, USDC } from "./fixtures.js";

const noSleep = async () => {};

describe("CoinGecko client — keyless GeckoTerminal base", () => {
  const { fetch, calls } = routeFetch([
    [`/pools/${POOL}/ohlcv/day`, () => ({ body: fixture("coingecko-onchain-ohlcv-day-cbbtc-usdc.json") })],
    [`/pools/${POOL}/trades`, () => ({ body: fixture("coingecko-onchain-trades-cbbtc-usdc.json") })],
    [`/networks/solana/pools/${POOL}`, () => ({ body: fixture("coingecko-onchain-pool-include-cbbtc-usdc.json") })],
    ["/search/pools", () => ({ body: fixture("coingecko-onchain-search-cbbtc.json") })],
    [`/tokens/${CBBTC}/pools`, () => ({ body: fixture("coingecko-onchain-token-pools-cbbtc.json") })],
    [`/tokens/${CBBTC}/info`, () => ({ body: fixture("coingecko-onchain-token-info-cbbtc.json") })],
    ["/trending_pools", () => ({ body: fixture("coingecko-onchain-trending-pools-solana.json") })],
    ["/dexes/orca/pools", () => ({ body: fixture("coingecko-onchain-dex-pools-orca.json") })],
    ["/simple/networks/solana/token_price/", () => ({ body: fixture("coingecko-onchain-token-price-cbbtc-usdc.json") })],
    ["/simple/price", () => ({ body: fixture("coingecko-simple-price-btc.json") })],
  ]);
  const cg = new CoinGeckoClient({ plan: "none", fetch, sleep: noSleep });

  it("pool: parses market data and relationships", async () => {
    const r = await cg.pool(POOL);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.baseMint).toBe(CBBTC);
    expect(r.data.quoteMint).toBe(USDC);
    expect(r.data.dexId).toBe("orca");
    expect(r.data.volumeUsd.h24).toBeGreaterThan(1e6);
    expect(r.data.reserveUsd).toBeGreaterThan(1e6);
    expect(r.data.baseSymbol).toBe("cbBTC");
    expect(r.source.kind).toBe("coingecko");
    expect(calls.at(-1)!.url.startsWith(GECKOTERMINAL_BASE + "/networks/solana/pools/")).toBe(true);
    expect(calls.at(-1)!.headers["x-cg-pro-api-key"]).toBeUndefined();
  });

  it("ohlcv: ascending candles", async () => {
    const r = await cg.ohlcv(POOL, "day", { limit: 180 });
    expect(r.ok && r.data.candles.length).toBe(180);
    if (r.ok) expect(r.data.candles[0]!.t).toBeLessThan(r.data.candles[1]!.t);
  });

  it("lists: search, token pools, trending, orca dex pools", async () => {
    for (const r of [await cg.searchPools("cbBTC"), await cg.tokenPools(CBBTC), await cg.trendingPools(), await cg.dexPools("orca")]) {
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.data.length).toBeGreaterThan(0);
    }
    const dex = await cg.dexPools("orca");
    if (dex.ok) expect(dex.data.every((p) => p.dexId === "orca")).toBe(true);
  });

  it("token info, prices, trades, simple price", async () => {
    const info = await cg.tokenInfo(CBBTC);
    expect(info.ok && info.data.coingeckoCoinId).toBe("coinbase-wrapped-btc");
    if (info.ok) {
      expect(info.data.mintAuthority).toBeNull();
      expect(info.data.top10HoldersPct).toBeGreaterThan(0);
    }
    const prices = await cg.tokenPrices([CBBTC, USDC]);
    expect(prices.ok && prices.data[USDC]).toBeGreaterThan(0.9);
    const trades = await cg.trades(POOL);
    expect(trades.ok && trades.data.length).toBeGreaterThan(0);
    const sp = await cg.simplePrice(["bitcoin", "coinbase-wrapped-btc"]);
    expect(sp.ok && sp.data.bitcoin!.usd).toBeGreaterThan(1000);
  });

  it("plan-gated endpoints degrade without calling the API", async () => {
    const n = calls.length;
    const th = await cg.topHolders(CBBTC);
    const mf = await cg.megafilterOrca();
    expect(th.ok).toBe(false);
    expect(mf.ok).toBe(false);
    if (!th.ok) {
      expect(th.reason).toBe("needs-plan");
      expect(th.requiredPlan).toBe("Analyst");
    }
    expect(calls.length).toBe(n);
  });
});

describe("CoinGecko client — Pro plan, retries, errors", () => {
  it("uses the Pro base, /onchain prefix and the pro header; key never in URL or source", async () => {
    const { fetch, calls } = routeFetch([["/onchain/networks/solana/pools/", () => ({ body: fixture("coingecko-onchain-pool-cbbtc-usdc.json") })]]);
    const cg = new CoinGeckoClient({ plan: "pro", apiKey: "TEST-KEY-123", fetch, sleep: noSleep });
    const r = await cg.pool(POOL);
    expect(r.ok).toBe(true);
    expect(calls[0]!.url.startsWith(`${COINGECKO_PRO_BASE}/onchain/networks/solana/pools/${POOL}`)).toBe(true);
    expect(calls[0]!.headers["x-cg-pro-api-key"]).toBe("TEST-KEY-123");
    expect(calls[0]!.url).not.toContain("TEST-KEY-123");
    expect(JSON.stringify(r)).not.toContain("TEST-KEY-123");
  });

  it("demo plan uses the demo header", async () => {
    const { fetch, calls } = routeFetch([["/simple/price", () => ({ body: fixture("coingecko-simple-price-btc.json") })]]);
    const cg = new CoinGeckoClient({ plan: "demo", apiKey: "D", fetch, sleep: noSleep });
    await cg.simplePrice(["bitcoin"]);
    expect(calls[0]!.headers["x-cg-demo-api-key"]).toBe("D");
    expect(calls[0]!.url.startsWith("https://api.coingecko.com/api/v3/simple/price")).toBe(true);
  });

  it("requires a key for pro/demo", () => {
    expect(() => new CoinGeckoClient({ plan: "pro" })).toThrow(/COINGECKO_API_KEY/);
    expect(coinGeckoConfigFromEnv({ COINGECKO_PLAN: "weird" }).plan).toBe("none");
  });

  it("retries 429 then succeeds; gives up with rate-limited", async () => {
    let n = 0;
    const { fetch } = routeFetch([["/pools/", () => (n++ < 1 ? { status: 429, body: {} } : { body: fixture("coingecko-onchain-pool-cbbtc-usdc.json") })]]);
    const cg = new CoinGeckoClient({ plan: "none", fetch, sleep: noSleep, retries: 2 });
    expect((await cg.pool(POOL)).ok).toBe(true);
    const always = routeFetch([["/pools/", () => ({ status: 429, body: {} })]]);
    const cg2 = new CoinGeckoClient({ plan: "none", fetch: always.fetch, sleep: noSleep, retries: 2 });
    const r = await cg2.pool(POOL);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("rate-limited");
    expect(always.calls.length).toBe(3);
  });

  it("maps 401 → needs-plan, 404 → not-found, bad JSON → error, network failure → error", async () => {
    const mk = (status: number, body: unknown = {}) => new CoinGeckoClient({ plan: "none", fetch: routeFetch([["", () => ({ status, body })]]).fetch, sleep: noSleep, retries: 0 });
    const r401 = await mk(401).tokenInfo(CBBTC);
    expect(!r401.ok && r401.reason).toBe("needs-plan");
    const r404 = await mk(404).pool(POOL);
    expect(!r404.ok && r404.reason).toBe("not-found");
    const bad = await mk(200, { nope: 1 }).pool(POOL);
    expect(!bad.ok && bad.reason).toBe("error");
    const throwing = new CoinGeckoClient({ plan: "none", fetch: (async () => { throw new Error("boom"); }) as typeof fetch, sleep: noSleep, retries: 1 });
    const ne = await throwing.pool(POOL);
    expect(!ne.ok && ne.reason).toBe("error");
  });
});

describe("Orca API (optional cross-check)", () => {
  it("parses the fixture", () => {
    const o = parseOrcaPool(fixture("orca-pool-cbbtc-usdc.json"));
    expect(o.feeRate).toBeCloseTo(0.0004, 12);
    expect(o.tickSpacing).toBe(4);
    expect(o.apr24hPct).toBeGreaterThan(100);
  });
  it("returns null when disabled or failing", async () => {
    expect(await fetchOrcaPoolStats(POOL, { enabled: false })).toBeNull();
    const { fetch } = routeFetch([["", () => ({ status: 500, body: {} })]]);
    expect(await fetchOrcaPoolStats(POOL, { enabled: true, fetch })).toBeNull();
  });
});
