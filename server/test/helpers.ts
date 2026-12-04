import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CoinGeckoClient, SolanaReader } from "@yield-ai-lp/core";
import { createDeps, setDeps, type Deps } from "@/lib/deps";
import { readEnv } from "@/lib/env";
import { resetRateLimits } from "@/lib/rate-limit";
import { loadRecording, rpcKey } from "./rpc-recording";

const RECORDING = loadRecording("solana-rpc-recording.json");

const FIX = join(fileURLToPath(new URL(".", import.meta.url)), "../../fixtures");
export const fx = <T = any>(n: string): T => JSON.parse(readFileSync(join(FIX, n), "utf8")) as T;

export const POOL = "HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM";
export const SOL_POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
export const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WSOL = "So11111111111111111111111111111111111111112";
export const KMNO_POOL = "3ndjN1nJVUKGrJBc1hhVpER6kWTZKHdyDrPyCJyX3CXK";
export const KMNO = "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS";
export const OWNER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

const acct = (n: string) => fx(n).result.value;
export const ACCOUNTS: Record<string, unknown> = {
  [POOL]: acct("solana-account-whirlpool-cbbtc-usdc.json"),
  [SOL_POOL]: acct("solana-account-whirlpool-sol-usdc.json"),
  [CBBTC]: acct("solana-account-mint-cbbtc.json"),
  [USDC]: acct("solana-account-mint-usdc.json"),
  [WSOL]: acct("solana-account-mint-wsol.json"),
  [KMNO_POOL]: acct("solana-account-whirlpool-kmno-usdc.json"),
  [KMNO]: acct("solana-account-mint-kmno.json"),
};

type Handler = (url: string, init?: RequestInit) => { status?: number; body: unknown } | undefined;

export interface Harness {
  deps: Deps;
  cgCalls: string[];
  rpcCalls: Array<{ method: string; params: unknown[] }>;
  /** Extra RPC method handlers (method → result). */
  rpc: Record<string, (params: any[]) => unknown>;
  accounts: Record<string, unknown>;
  cgRoutes: Array<[string | RegExp, () => { status?: number; body: unknown }]>;
  extra: Handler[];
  useRecording: boolean;
}

export function cgFixtureRoutes(): Harness["cgRoutes"] {
  return [
    [`/pools/${POOL}/ohlcv/hour`, () => ({ body: fx("coingecko-onchain-ohlcv-hour-cbbtc-usdc.json") })],
    [`/pools/${POOL}/ohlcv/day`, () => ({ body: fx("coingecko-onchain-ohlcv-day-cbbtc-usdc.json") })],
    [`/pools/${KMNO_POOL}/ohlcv/hour`, () => ({ body: fx("coingecko-onchain-ohlcv-hour-token-kmno-usdc.json") })],
    [`/networks/solana/pools/${KMNO_POOL}`, () => ({ body: fx("coingecko-onchain-pool-include-kmno-usdc.json") })],
    [`/tokens/${KMNO}/info`, () => ({ body: fx("coingecko-onchain-token-info-kmno.json") })],
    [`/pools/${SOL_POOL}/ohlcv/hour`, () => ({ body: fx("coingecko-onchain-ohlcv-hour-token-sol-usdc.json") })],
    [`/pools/${POOL}/trades`, () => ({ body: fx("coingecko-onchain-trades-cbbtc-usdc.json") })],
    [`/networks/solana/pools/${POOL}`, () => ({ body: fx("coingecko-onchain-pool-include-cbbtc-usdc.json") })],
    [`/networks/solana/pools/${SOL_POOL}`, () => ({ body: fx("coingecko-onchain-pool-include-sol-usdc.json") })],
    [`/tokens/${CBBTC}/info`, () => ({ body: fx("coingecko-onchain-token-info-cbbtc.json") })],
    [`/tokens/${USDC}/info`, () => ({ body: fx("coingecko-onchain-token-info-usdc.json") })],
    [`/tokens/${WSOL}/info`, () => ({ body: fx("coingecko-onchain-token-info-sol.json") })],
    [`/tokens/${CBBTC}/pools`, () => ({ body: fx("coingecko-onchain-token-pools-cbbtc.json") })],
    ["/search/pools", () => ({ body: fx("coingecko-onchain-search-cbbtc.json") })],
    ["/trending_pools", () => ({ body: fx("coingecko-onchain-trending-pools-solana.json") })],
    ["/dexes/orca/pools", () => ({ body: fx("coingecko-onchain-dex-pools-orca.json") })],
    ["/simple/networks/solana/token_price/", () => ({ body: fx("coingecko-onchain-token-price-cbbtc-usdc.json") })],
    ["/simple/price", () => ({ body: fx("coingecko-simple-price-btc.json") })],
  ];
}

export function makeHarness(envOverrides: Record<string, string> = {}): Harness {
  resetRateLimits();
  const h: Harness = {
    deps: undefined as unknown as Deps,
    cgCalls: [],
    rpcCalls: [],
    rpc: {},
    accounts: { ...ACCOUNTS },
    cgRoutes: cgFixtureRoutes(),
    extra: [],
    useRecording: true,
  };
  const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const cgFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    h.cgCalls.push(url);
    for (const [m, fn] of h.cgRoutes) {
      if (typeof m === "string" ? url.includes(m) : m.test(url)) {
        const r = fn();
        return respond(r.status ?? 200, r.body);
      }
    }
    return respond(404, { errors: [{ status: "404" }] });
  }) as typeof fetch;
  const otherFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://rpc.test")) {
      const { method, params } = JSON.parse(String(init?.body));
      h.rpcCalls.push({ method, params });
      const fn0 = h.rpc[method];
      if (fn0) return respond(200, { jsonrpc: "2.0", id: 1, result: fn0(params) });
      const key = rpcKey(method, params);
      if (h.useRecording && key in RECORDING) return respond(200, { jsonrpc: "2.0", id: 1, result: RECORDING[key] });
      if (method === "getMultipleAccounts") {
        return respond(200, { jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value: (params[0] as string[]).map((a) => h.accounts[a] ?? null) } });
      }
      const fn = h.rpc[method];
      if (fn) return respond(200, { jsonrpc: "2.0", id: 1, result: fn(params) });
      return respond(200, { jsonrpc: "2.0", id: 1, error: { message: `no mock for ${method}` } });
    }
    for (const e of h.extra) {
      const r = e(url, init);
      if (r) return respond(r.status ?? 200, r.body);
    }
    if (url.startsWith("https://api.orca.so")) return respond(200, fx("orca-pool-cbbtc-usdc.json"));
    return respond(404, {});
  }) as typeof fetch;
  const env = readEnv({ COINGECKO_PLAN: "none", SOLANA_RPC_URL: "https://rpc.test", ORCA_API_ENABLED: "true", FEE_BPS: "1000", ...envOverrides });
  h.deps = createDeps({
    env,
    fetch: otherFetch,
    cg: new CoinGeckoClient({ ...env.coingecko, fetch: cgFetch, sleep: async () => {}, retries: 0 }),
    reader: new SolanaReader(env.rpcUrl, otherFetch),
    now: () => new Date("2026-12-05T00:00:00Z"),
  });
  setDeps(h.deps);
  return h;
}

export async function body(res: Response): Promise<any> {
  return JSON.parse(await res.text());
}

export const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });
