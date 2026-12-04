/**
 * AI allowance: a free daily allowance per wallet, plus credits from the Yield AI fee the wallet
 * paid on LP claims ("your LP fees pay for your AI", SPEC §9). Fees paid are counted from chain:
 * the wallet's transactions carrying the memo `yield-ai-lp:fee:v1`, and the fee recipient's token
 * balance gain in each (the pre/post-balance method follows yield-ai-agent
 * `src/lib/credits/realizedFees.ts`, MIT, © 2026 Yield AI).
 */
import type { Deps } from "../deps";
import { FEE_MEMO } from "../tx/fee";
import { cgPrices } from "../pool";

type TokenBalance = { owner?: string; mint?: string; uiTokenAmount?: { amount?: string; decimals?: number } };
export type ParsedTx = { meta?: { err?: unknown; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null } | null;

/** The recipient's gain per mint in one transaction, in raw units (failed or unrelated → empty). */
export function recipientGains(tx: ParsedTx, recipient: string): Record<string, { raw: bigint; decimals: number }> {
  const meta = tx?.meta;
  const out: Record<string, { raw: bigint; decimals: number }> = {};
  if (!meta || meta.err) return out;
  const add = (list: TokenBalance[] | undefined, sign: bigint) => {
    for (const b of list ?? []) {
      if (b.owner !== recipient || !b.mint) continue;
      const cur = out[b.mint] ?? { raw: 0n, decimals: b.uiTokenAmount?.decimals ?? 0 };
      cur.raw += sign * BigInt(b.uiTokenAmount?.amount ?? "0");
      out[b.mint] = cur;
    }
  };
  add(meta.postTokenBalances, 1n);
  add(meta.preTokenBalances, -1n);
  for (const k of Object.keys(out)) if (out[k]!.raw <= 0n) delete out[k];
  return out;
}

export interface FeesPaid {
  txCount: number;
  usd: number;
  byMint: Record<string, number>;
  scannedSignatures: number;
}

/** Yield AI fees this wallet paid (last 1000 signatures, up to 40 fee transactions). */
export async function feesPaid(deps: Deps, wallet: string): Promise<FeesPaid> {
  const recipient = deps.env.feeRecipient;
  const empty: FeesPaid = { txCount: 0, usd: 0, byMint: {}, scannedSignatures: 0 };
  if (!recipient) return empty;
  return deps.cache.memo(`ai:fees:${wallet}`, 10 * 60_000, async () => {
    const sigs = await deps.reader.call<Array<{ signature: string; err: unknown; memo: string | null }>>("getSignaturesForAddress", [wallet, { limit: 1000 }]);
    const feeSigs = sigs.filter((s) => !s.err && typeof s.memo === "string" && s.memo.includes(FEE_MEMO)).slice(0, 40);
    const totals: Record<string, { raw: bigint; decimals: number }> = {};
    for (const s of feeSigs) {
      const tx = await deps.reader.call<ParsedTx>("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
      for (const [mint, g] of Object.entries(recipientGains(tx, recipient))) {
        const cur = totals[mint] ?? { raw: 0n, decimals: g.decimals };
        cur.raw += g.raw;
        totals[mint] = cur;
      }
    }
    const mints = Object.keys(totals);
    const prices = mints.length ? await cgPrices(deps, mints) : null;
    const byMint: Record<string, number> = {};
    let usd = 0;
    for (const m of mints) {
      const ui = Number(totals[m]!.raw) / 10 ** totals[m]!.decimals;
      byMint[m] = ui;
      const p = prices?.ok ? prices.data[m] : undefined;
      if (p) usd += ui * p;
    }
    return { txCount: feeSigs.length, usd, byMint, scannedSignatures: sigs.length };
  });
}

/** Per-wallet usage counters: memory, or Upstash Redis REST when configured. */
export interface UsageStore {
  get(key: string): Promise<number>;
  incr(key: string, ttlSeconds: number): Promise<number>;
}

export class MemoryUsage implements UsageStore {
  private m = new Map<string, number>();
  async get(k: string) {
    return this.m.get(k) ?? 0;
  }
  async incr(k: string) {
    const v = (this.m.get(k) ?? 0) + 1;
    this.m.set(k, v);
    return v;
  }
}

export class UpstashUsage implements UsageStore {
  constructor(private readonly url: string, private readonly token: string, private readonly fetchFn: typeof fetch) {}
  private async cmd<T>(...args: string[]): Promise<T> {
    const res = await this.fetchFn(this.url, { method: "POST", headers: { Authorization: `Bearer ${this.token}`, "content-type": "application/json" }, body: JSON.stringify(args) });
    const j = (await res.json()) as { result?: T; error?: string };
    if (!res.ok || j.error) throw new Error("Upstash error");
    return j.result as T;
  }
  async get(k: string) {
    return Number((await this.cmd<string | null>("GET", k)) ?? 0);
  }
  async incr(k: string, ttl: number) {
    const v = await this.cmd<number>("INCR", k);
    if (v === 1) await this.cmd("EXPIRE", k, String(ttl));
    return v;
  }
}

let usage: UsageStore | null = null;
export function getUsage(deps: Deps): UsageStore {
  if (!usage) usage = deps.env.upstash ? new UpstashUsage(deps.env.upstash.url, deps.env.upstash.token, deps.fetch) : new MemoryUsage();
  return usage;
}
export function setUsage(u: UsageStore | null) {
  usage = u;
}

export interface Allowance {
  freePerDay: number;
  usedToday: number;
  feeCredits: number;
  feeCreditsUsed: number;
  feesPaidUsd: number;
  feeTxCount: number;
  usdPerRequest: number;
  allowed: boolean;
  source: "free" | "fee-credits" | null;
}

function envNum(v: string | undefined, d: number) {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? n : d;
}

export async function allowanceFor(deps: Deps, wallet: string, now = deps.now()): Promise<Allowance> {
  const freePerDay = Math.floor(envNum(process.env.AI_FREE_REQUESTS_PER_DAY, 20));
  const usdPerRequest = envNum(process.env.AI_USD_PER_REQUEST, 0.01) || 0.01;
  const day = now.toISOString().slice(0, 10);
  const u = getUsage(deps);
  const [usedToday, feeCreditsUsed] = await Promise.all([u.get(`ylp:ai:day:${day}:${wallet}`), u.get(`ylp:ai:credits:${wallet}`)]);
  let paid: FeesPaid = { txCount: 0, usd: 0, byMint: {}, scannedSignatures: 0 };
  try {
    paid = await feesPaid(deps, wallet);
  } catch {
    /* RPC trouble: fee credits count as 0 this time */
  }
  const feeCredits = Math.floor(paid.usd / usdPerRequest);
  const source = usedToday < freePerDay ? "free" : feeCreditsUsed < feeCredits ? "fee-credits" : null;
  return { freePerDay, usedToday, feeCredits, feeCreditsUsed, feesPaidUsd: paid.usd, feeTxCount: paid.txCount, usdPerRequest, allowed: source !== null, source };
}

export async function consume(deps: Deps, wallet: string, a: Allowance, now = deps.now()) {
  const u = getUsage(deps);
  if (a.source === "free") await u.incr(`ylp:ai:day:${now.toISOString().slice(0, 10)}:${wallet}`, 2 * 86400);
  else if (a.source === "fee-credits") await u.incr(`ylp:ai:credits:${wallet}`, 400 * 86400);
}
