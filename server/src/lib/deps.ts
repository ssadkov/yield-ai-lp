import { CoinGeckoClient, SolanaReader } from "@yield-ai-lp/core";
import { readEnv, type ServerEnv } from "./env";
import { TtlCache } from "./cache";

/** Everything a route needs from the outside world. Tests replace it with setDeps(). */
export interface Deps {
  env: ServerEnv;
  cg: CoinGeckoClient;
  reader: SolanaReader;
  /** fetch for non-CoinGecko HTTP (Orca API, Expo push, AI provider). */
  fetch: typeof fetch;
  cache: TtlCache;
  now: () => Date;
}

let current: Deps | null = null;

export function createDeps(overrides: Partial<Deps> & { env?: ServerEnv } = {}): Deps {
  const env = overrides.env ?? readEnv();
  const f = overrides.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return {
    env,
    fetch: f,
    cg: overrides.cg ?? new CoinGeckoClient({ ...env.coingecko }),
    reader: overrides.reader ?? new SolanaReader(env.rpcUrl, f),
    cache: overrides.cache ?? new TtlCache(),
    now: overrides.now ?? (() => new Date()),
  };
}

export function getDeps(): Deps {
  if (!current) current = createDeps();
  return current;
}

/** Test hook. Pass null to reset to env-based defaults. */
export function setDeps(d: Deps | null) {
  current = d;
}
