import { beforeEach, describe, expect, it } from "vitest";
import { body, makeHarness, type Harness } from "./helpers";
import { REC } from "./recorded";
import { evaluateAlerts, DEFAULT_SETTINGS, type PositionSnapshot } from "@/lib/alerts/evaluate";
import { MemoryStore, setStore, UpstashStore } from "@/lib/alerts/store";
import { isExpoPushToken } from "@/lib/alerts/push";
import { pegSignals } from "@/lib/alerts/run";
import { POST as subscribe } from "@/app/api/v1/alerts/subscribe/route";
import { POST as unsubscribe } from "@/app/api/v1/alerts/unsubscribe/route";
import { GET as cron } from "@/app/api/v1/cron/check-alerts/route";

const TOKEN = "ExponentPushToken[abcdefghijklmnopqrstuv]";
const now = new Date("2026-12-05T12:00:00Z");
const snap = (over: Partial<PositionSnapshot> = {}): PositionSnapshot => ({
  positionMint: "M1",
  pool: "P1",
  label: "cbBTC/USDC",
  symbolA: "cbBTC",
  symbolB: "USDC",
  status: "in-range",
  nearEdge: false,
  nearestEdge: "lower",
  toLowerPct: -8,
  toUpperPct: 9,
  price: 48000,
  lowerPrice: 44000,
  upperPrice: 52000,
  ...over,
});
const empty = { status: {}, sent: {} };

describe("evaluateAlerts", () => {
  it("near edge fires once per cooldown", () => {
    const a = evaluateAlerts({ settings: DEFAULT_SETTINGS, positions: [snap({ nearEdge: true, toLowerPct: -1.2 })], pools: {}, pegs: [], state: empty, now });
    expect(a.events.map((e) => e.kind)).toEqual(["near-edge"]);
    expect(a.events[0]!.url).toBe("yieldailp://position/M1?action=rebalance");
    expect(a.events[0]!.body).toMatch(/100 % cbBTC/);
    const b = evaluateAlerts({ settings: DEFAULT_SETTINGS, positions: [snap({ nearEdge: true })], pools: {}, pegs: [], state: a.state, now: new Date(now.getTime() + 30 * 60_000) });
    expect(b.events).toEqual([]);
    const c = evaluateAlerts({ settings: DEFAULT_SETTINGS, positions: [snap({ nearEdge: true })], pools: {}, pegs: [], state: a.state, now: new Date(now.getTime() + 61 * 60_000) });
    expect(c.events).toHaveLength(1);
  });
  it("out-of-range and back-in-range fire on transitions only", () => {
    const s0 = evaluateAlerts({ settings: DEFAULT_SETTINGS, positions: [snap()], pools: {}, pegs: [], state: empty, now }).state;
    const out = evaluateAlerts({ settings: DEFAULT_SETTINGS, positions: [snap({ status: "above-range" })], pools: {}, pegs: [], state: s0, now });
    expect(out.events.map((e) => e.kind)).toEqual(["out-of-range"]);
    expect(out.events[0]!.body).toMatch(/100 % USDC/);
    const again = evaluateAlerts({ settings: DEFAULT_SETTINGS, positions: [snap({ status: "above-range" })], pools: {}, pegs: [], state: out.state, now });
    expect(again.events).toEqual([]);
    const back = evaluateAlerts({ settings: DEFAULT_SETTINGS, positions: [snap()], pools: {}, pegs: [], state: out.state, now });
    expect(back.events.map((e) => e.kind)).toEqual(["back-in-range"]);
  });
  it("vol spike, fee drop and peg", () => {
    const r = evaluateAlerts({
      settings: DEFAULT_SETTINGS,
      positions: [snap()],
      pools: { P1: { recentSigmaDaily: 0.08, planSigmaDaily: 0.03, volumeTrend: 0.3 } },
      pegs: [{ mint: "C", symbol: "cbBTC", deviationPct: -0.9, targetLabel: "bitcoin" }, { mint: "U", symbol: "USDC", deviationPct: 0.1, targetLabel: "$1" }],
      state: empty,
      now,
    });
    expect(r.events.map((e) => e.kind).sort()).toEqual(["fee-drop", "peg", "vol-spike"]);
  });
  it("quiet hours keep only out-of-range; kinds filter", () => {
    const settings = { ...DEFAULT_SETTINGS, quietHours: { startHour: 22, endHour: 7, tzOffsetMinutes: 0 } };
    const night = new Date("2026-12-05T23:30:00Z");
    const r = evaluateAlerts({ settings, positions: [snap({ positionMint: "A", nearEdge: true }), snap({ positionMint: "B", status: "below-range" })], pools: {}, pegs: [], state: empty, now: night });
    expect(r.events.map((e) => e.kind)).toEqual(["out-of-range"]);
    const only = evaluateAlerts({ settings: { ...DEFAULT_SETTINGS, kinds: ["peg"] }, positions: [snap({ nearEdge: true })], pools: {}, pegs: [], state: empty, now });
    expect(only.events).toEqual([]);
  });
});

describe("alert storage", () => {
  it("memory store round-trip", async () => {
    const s = new MemoryStore();
    await s.putSubscription({ owner: "o", expoPushToken: TOKEN, settings: DEFAULT_SETTINGS, createdAt: "x" });
    expect(await s.listSubscriptions()).toHaveLength(1);
    await s.setState("o", { status: { m: "in-range" }, sent: {} });
    expect((await s.getState("o")).status.m).toBe("in-range");
    expect(await s.deleteSubscription("o", TOKEN)).toBe(true);
  });
  it("Upstash adapter speaks the REST command format", async () => {
    const calls: unknown[] = [];
    const f = (async (_u: unknown, init?: RequestInit) => {
      const cmd = JSON.parse(String(init!.body));
      calls.push(cmd);
      const result = cmd[0] === "HVALS" ? [JSON.stringify({ owner: "o" })] : cmd[0] === "GET" ? null : 1;
      return new Response(JSON.stringify({ result }), { status: 200 });
    }) as typeof fetch;
    const s = new UpstashStore("https://up.example", "tok", f);
    await s.putSubscription({ owner: "o", expoPushToken: TOKEN, settings: DEFAULT_SETTINGS, createdAt: "x" });
    expect((await s.listSubscriptions())[0]!.owner).toBe("o");
    expect((await s.getState("o")).sent).toEqual({});
    expect(calls[0]).toEqual(["HSET", "ylp:subs", `o|${TOKEN}`, expect.any(String)]);
  });
  it("push token format", () => {
    expect(isExpoPushToken(TOKEN)).toBe(true);
    expect(isExpoPushToken("ExpoPushToken[xxxxxxxxxxxx]")).toBe(true);
    expect(isExpoPushToken("hello")).toBe(false);
  });
});

describe("alert endpoints + cron", () => {
  let h: Harness;
  let pushes: any[];
  beforeEach(() => {
    h = makeHarness({ CRON_SECRET: "s3cret-value" });
    setStore(new MemoryStore());
    pushes = [];
    h.extra.push((url, init) => {
      if (!url.startsWith("https://exp.host")) return undefined;
      const msgs = JSON.parse(String(init?.body));
      pushes.push(...msgs);
      return { body: { data: msgs.map(() => ({ status: "ok" })) } };
    });
  });
  const post = (b: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(b) });

  it("subscribe validates; cron needs the bearer secret", async () => {
    expect((await subscribe(post({ owner: REC.owner, expoPushToken: "nope" }))).status).toBe(400);
    expect((await subscribe(post({ owner: REC.owner, expoPushToken: TOKEN, settings: { nearEdgeThreshold: 0.99 } }))).status).toBe(400);
    expect((await subscribe(post({ owner: REC.owner, expoPushToken: TOKEN }))).status).toBe(200);
    expect((await cron(new Request("http://x"))).status).toBe(401);
    expect((await cron(new Request("http://x", { headers: { authorization: "Bearer wrong-value!" } }))).status).toBe(401);
  });

  it("cron evaluates the recorded wallet and sends via Expo push with a deep link", async () => {
    await subscribe(post({ owner: REC.owner, expoPushToken: TOKEN, settings: { nearEdgeThreshold: 0.9 } }));
    const res = await cron(new Request("http://x", { headers: { authorization: "Bearer s3cret-value" } }));
    const b = await body(res);
    expect(res.status).toBe(200);
    expect(b.subscriptions).toBe(1);
    expect(b.errors).toBe(0);
    expect(b.sent).toBe(b.events);
    for (const m of pushes) {
      expect(m.to).toBe(TOKEN);
      expect(m.data.url).toMatch(/^yieldailp:\/\//);
    }
    expect(b.events).toBeGreaterThan(0); // first run: status recorded, near-edge at threshold 0.9
    // second run within the cooldown: no transitions, cooldown holds → nothing new
    const again = await body(await cron(new Request("http://x", { headers: { authorization: "Bearer s3cret-value" } })));
    expect(again.events).toBe(0);
  });

  it("cron is disabled without a configured secret", async () => {
    makeHarness({});
    expect((await cron(new Request("http://x"))).status).toBe(503);
  });

  it("unsubscribe needs the device token", async () => {
    await subscribe(post({ owner: REC.owner, expoPushToken: TOKEN }));
    const r = await body(await unsubscribe(post({ owner: REC.owner, expoPushToken: "ExponentPushToken[zzzzzzzzzzzzzzz]" })));
    expect(r.removed).toBe(false);
    expect((await body(await unsubscribe(post({ owner: REC.owner, expoPushToken: TOKEN })))).removed).toBe(true);
  });

  it("peg signals from CoinGecko simple/price: cbBTC vs bitcoin, USDC vs $1", async () => {
    const pegs = await pegSignals(h.deps, ["cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"]);
    const cb = pegs.find((p) => p.symbol === "cbBTC")!;
    expect(cb.deviationPct).toBeCloseTo((47859 / 47807 - 1) * 100, 6);
    const usdc = pegs.find((p) => p.symbol === "USDC")!;
    expect(usdc.deviationPct).toBeCloseTo((0.999126 - 1) * 100, 6);
  });
});
