import { base64ToBytes, decodeMint, decodeWhirlpool, WHIRLPOOL_PROGRAM_ID, type MintAccount, type WhirlpoolAccount } from "./accounts.js";

export interface RawAccount {
  owner: string;
  data: Uint8Array;
}

/** Minimal JSON-RPC reader: getMultipleAccounts with base64 data. Fetch is injectable for tests. */
export class SolanaReader {
  constructor(
    private readonly rpcUrl: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly timeoutMs = 10_000
  ) {}

  async call<T>(method: string, params: unknown[]): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(this.rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`RPC ${method} HTTP ${res.status}`);
      const json = (await res.json()) as { result?: T; error?: { message?: string } };
      if (json.error) throw new Error(`RPC ${method}: ${json.error.message ?? "error"}`);
      return json.result as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async getAccounts(addresses: string[]): Promise<Array<RawAccount | null>> {
    const out: Array<RawAccount | null> = [];
    for (let i = 0; i < addresses.length; i += 100) {
      const chunk = addresses.slice(i, i + 100);
      const r = await this.call<{ value: Array<{ owner: string; data: [string, string] } | null> }>(
        "getMultipleAccounts",
        [chunk, { encoding: "base64", commitment: "confirmed" }]
      );
      for (const v of r.value) out.push(v ? { owner: v.owner, data: base64ToBytes(v.data[0]) } : null);
    }
    return out;
  }

  async getWhirlpool(address: string): Promise<WhirlpoolAccount> {
    const [acc] = await this.getAccounts([address]);
    if (!acc) throw new NotFoundError("Whirlpool account not found");
    if (acc.owner !== WHIRLPOOL_PROGRAM_ID) throw new NotWhirlpoolError("account is not owned by the Orca Whirlpool program");
    return decodeWhirlpool(acc.data, address);
  }

  async getMints(mints: string[]): Promise<Record<string, MintAccount>> {
    const accs = await this.getAccounts(mints);
    const out: Record<string, MintAccount> = {};
    accs.forEach((acc, i) => {
      if (!acc) return;
      try {
        out[mints[i]!] = decodeMint(acc.data, mints[i]!, acc.owner);
      } catch {
        /* not a mint */
      }
    });
    return out;
  }
}

export class NotFoundError extends Error {}
export class NotWhirlpoolError extends Error {}
