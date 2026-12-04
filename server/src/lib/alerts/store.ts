import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface AlertSettings {
  /** Near-edge when d < threshold (SPEC §5). */
  nearEdgeThreshold: number;
  /** Peg deviation alert, in %. */
  pegDeviationPct: number;
  /** Quiet hours in the device's local time: only out-of-range alerts are sent then. */
  quietHours: { startHour: number; endHour: number; tzOffsetMinutes: number } | null;
  /** Kinds the user wants. */
  kinds: AlertKind[];
}

export type AlertKind = "near-edge" | "out-of-range" | "back-in-range" | "peg" | "vol-spike" | "fee-drop";
export const ALL_KINDS: AlertKind[] = ["near-edge", "out-of-range", "back-in-range", "peg", "vol-spike", "fee-drop"];

export interface Subscription {
  owner: string;
  expoPushToken: string;
  settings: AlertSettings;
  createdAt: string;
}

export interface AlertState {
  /** Last seen range status per position mint. */
  status: Record<string, string>;
  /** Last send time per `${subject}:${kind}`. */
  sent: Record<string, string>;
}

/** Storage for subscriptions and alert state (SPEC §6): memory/JSON file or Upstash Redis REST. */
export interface AlertStore {
  listSubscriptions(): Promise<Subscription[]>;
  putSubscription(s: Subscription): Promise<void>;
  deleteSubscription(owner: string, expoPushToken: string): Promise<boolean>;
  getState(owner: string): Promise<AlertState>;
  setState(owner: string, state: AlertState): Promise<void>;
}

const subKey = (owner: string, token: string) => `${owner}|${token}`;
const emptyState = (): AlertState => ({ status: {}, sent: {} });

/** In-memory store; persists to a JSON file when `path` is given (development only). */
export class MemoryStore implements AlertStore {
  private subs = new Map<string, Subscription>();
  private states = new Map<string, AlertState>();
  constructor(private readonly path?: string) {
    if (path && existsSync(path)) {
      const j = JSON.parse(readFileSync(path, "utf8")) as { subs?: Subscription[]; states?: Record<string, AlertState> };
      for (const s of j.subs ?? []) this.subs.set(subKey(s.owner, s.expoPushToken), s);
      for (const [k, v] of Object.entries(j.states ?? {})) this.states.set(k, v);
    }
  }
  private flush() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify({ subs: [...this.subs.values()], states: Object.fromEntries(this.states) }, null, 2));
  }
  async listSubscriptions() {
    return [...this.subs.values()];
  }
  async putSubscription(s: Subscription) {
    this.subs.set(subKey(s.owner, s.expoPushToken), s);
    this.flush();
  }
  async deleteSubscription(owner: string, token: string) {
    const ok = this.subs.delete(subKey(owner, token));
    this.flush();
    return ok;
  }
  async getState(owner: string) {
    return structuredClone(this.states.get(owner) ?? emptyState());
  }
  async setState(owner: string, state: AlertState) {
    this.states.set(owner, state);
    this.flush();
  }
}

/** Upstash Redis over its REST API (one command per request, JSON body). */
export class UpstashStore implements AlertStore {
  constructor(private readonly url: string, private readonly token: string, private readonly fetchFn: typeof fetch = fetch) {}
  private async cmd<T = unknown>(...args: string[]): Promise<T> {
    const res = await this.fetchFn(this.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);
    const j = (await res.json()) as { result?: T; error?: string };
    if (j.error) throw new Error(`Upstash: ${j.error}`);
    return j.result as T;
  }
  async listSubscriptions() {
    const all = (await this.cmd<string[]>("HVALS", "ylp:subs")) ?? [];
    return all.map((s) => JSON.parse(s) as Subscription);
  }
  async putSubscription(s: Subscription) {
    await this.cmd("HSET", "ylp:subs", subKey(s.owner, s.expoPushToken), JSON.stringify(s));
  }
  async deleteSubscription(owner: string, token: string) {
    return (await this.cmd<number>("HDEL", "ylp:subs", subKey(owner, token))) > 0;
  }
  async getState(owner: string) {
    const s = await this.cmd<string | null>("GET", `ylp:state:${owner}`);
    return s ? (JSON.parse(s) as AlertState) : emptyState();
  }
  async setState(owner: string, state: AlertState) {
    await this.cmd("SET", `ylp:state:${owner}`, JSON.stringify(state), "EX", String(60 * 60 * 24 * 30));
  }
}

let store: AlertStore | null = null;
export function getStore(env: { upstash: { url: string; token: string } | null }, fetchFn?: typeof fetch): AlertStore {
  if (!store) store = env.upstash ? new UpstashStore(env.upstash.url, env.upstash.token, fetchFn) : new MemoryStore(process.env.ALERTS_JSON_PATH || undefined);
  return store;
}
export function setStore(s: AlertStore | null) {
  store = s;
}
