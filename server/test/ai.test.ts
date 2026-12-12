import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, sign as nodeSign } from "node:crypto";
import { base58Encode, signInMessage } from "@yield-ai-lp/core";
import { body, makeHarness, USDC, type Harness } from "./helpers";
import { POST as challenge } from "@/app/api/v1/ai/challenge/route";
import { POST as session } from "@/app/api/v1/ai/session/route";
import { GET as status } from "@/app/api/v1/ai/status/route";
import { POST as chat } from "@/app/api/v1/ai/chat/route";
import { checkE2eeBody, checkE2eeHeaders, checkStandardBody } from "@/lib/ai/policy";
import { MemoryUsage, recipientGains, setUsage } from "@/lib/ai/credits";

const SECRET = "x".repeat(40);
const RECIPIENT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

function wallet() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url");
  return { address: base58Encode(new Uint8Array(raw)), sign: (msg: Uint8Array) => nodeSign(null, msg, privateKey).toString("base64") };
}

const post = (b: unknown, headers: Record<string, string> = {}) => new Request("http://x", { method: "POST", body: typeof b === "string" ? b : JSON.stringify(b), headers });

async function signIn(w: ReturnType<typeof wallet>) {
  const c = await body(await challenge(post({ wallet: w.address })));
  const text = signInMessage(c);
  const r = await session(post({ ...c, signature: w.sign(new TextEncoder().encode(text)) }));
  return { res: r, c };
}

let h: Harness;
let providerCalls: Array<{ url: string; auth: string | null; body: any }>;
beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("AI_FREE_REQUESTS_PER_DAY", "2");
  setUsage(new MemoryUsage());
  h = makeHarness({ AI_BASE_URL: "https://ai.test/v1", AI_API_KEY: "ai-key-for-tests", AI_MODEL: "test/model", FEE_RECIPIENT: RECIPIENT });
  providerCalls = [];
  h.extra.push((url, init) => {
    if (!url.startsWith("https://ai.test")) return undefined;
    providerCalls.push({ url, auth: (init?.headers as Record<string, string>)?.authorization ?? null, body: JSON.parse(String(init?.body)) });
    return { body: { model: "test/model", choices: [{ message: { role: "assistant", content: "Hello. Source: CoinGecko." }, finish_reason: "stop" }], usage: { total_tokens: 10 } } };
  });
  h.rpc.getSignaturesForAddress = () => [];
});
afterEach(() => vi.unstubAllEnvs());

const chatBody = (over: Record<string, unknown> = {}) => ({
  model: "test/model",
  max_tokens: 500,
  messages: [{ role: "system", content: "rules" }, { role: "user", content: "What width for a week?" }],
  tools: [{ type: "function", function: { name: "plan_range", description: "x", parameters: {} } }],
  ...over,
});

describe("AI sign-in (SIWS-style, signMessage)", () => {
  it("issues a session for a real Ed25519 signature; rejects a wrong signer and a forged tag", async () => {
    const w = wallet();
    const { res, c } = await signIn(w);
    expect(res.status).toBe(200);
    const tok = (await body(res)).token as string;
    expect(tok.startsWith(`${w.address}.`)).toBe(true);
    const other = wallet();
    const bad = await session(post({ ...c, signature: other.sign(new TextEncoder().encode(signInMessage(c))) }));
    expect(bad.status).toBe(401);
    const forged = await session(post({ ...c, tag: "AAAA", signature: w.sign(new TextEncoder().encode(signInMessage(c))) }));
    expect(forged.status).toBe(401);
  });
  it("503 without SESSION_SECRET", async () => {
    vi.stubEnv("SESSION_SECRET", "");
    expect((await challenge(post({ wallet: wallet().address }))).status).toBe(503);
  });
});

describe("AI proxy", () => {
  async function token() {
    const w = wallet();
    const { res } = await signIn(w);
    return { w, tok: (await body(res)).token as string };
  }

  it("401 without a session", async () => {
    expect((await chat(post(chatBody()))).status).toBe(401);
  });

  it("forwards with the provider key, returns the message, labels privacy honestly, counts usage", async () => {
    const { tok } = await token();
    const res = await chat(post(chatBody(), { "x-ylp-session": tok }));
    const b = await body(res);
    expect(res.status).toBe(200);
    expect(b.message.content).toMatch(/Hello/);
    expect(b.privacy.e2ee).toBe(false);
    expect(b.privacy.text).toMatch(/not end-to-end encrypted/);
    expect(providerCalls[0]!.url).toBe("https://ai.test/v1/chat/completions");
    expect(providerCalls[0]!.auth).toBe("Bearer ai-key-for-tests");
    expect(JSON.stringify(b)).not.toContain("ai-key-for-tests");
  });

  it("forwards only validated NEAR encryption headers and rejects clear tool calls", async () => {
    const { tok } = await token();
    const headers = {
      "x-ylp-session": tok, "x-encryption-version": "2", "x-signing-algo": "ed25519",
      "x-model-pub-key": "a".repeat(64), "x-client-pub-key": "b".repeat(64),
    };
    const encrypted = "ae".repeat(86);
    const request = { model: "test/model", max_tokens: 900, messages: [{ role: "user", content: encrypted }] };
    const call = { id: "call_1", type: "function", function: { name: encrypted, arguments: "plain" } };
    const messages = [{ role: "assistant", content: null, tool_calls: [call] }];
    expect((await chat(post({ ...request, messages }, headers))).status).toBe(400);
    expect((await chat(post({ ...request, metadata: "plain" }, headers))).status).toBe(400);
    expect((await chat(post(request, { ...headers, "x-client-pub-key": "" }))).status).toBe(400);
    expect(providerCalls).toHaveLength(0);
    h.extra.unshift((url, init) => {
      if (!url.startsWith("https://ai.test")) return undefined;
      const sent = new Headers(init?.headers);
      expect(sent.get("x-encrypt-all-fields")).toBe("true");
      expect(sent.get("x-model-pub-key")).toBe(headers["x-model-pub-key"]);
      expect(sent.get("x-client-pub-key")).toBe(headers["x-client-pub-key"]);
      expect(sent.has("x-ylp-session")).toBe(false);
      expect(JSON.parse(String(init?.body))).toEqual(request);
      return { body: { choices: [{ message: { role: "assistant", content: encrypted } }] } };
    });
    const result = await body(await chat(post(request, headers)));
    expect(result.message.content).toBe(encrypted);
    expect(result.privacy.e2ee).toBe(true);
  });

  it("enforces the free daily allowance (2 in this test) → 402", async () => {
    const { tok } = await token();
    expect((await chat(post(chatBody(), { "x-ylp-session": tok }))).status).toBe(200);
    expect((await chat(post(chatBody(), { "x-ylp-session": tok }))).status).toBe(200);
    const third = await chat(post(chatBody(), { "x-ylp-session": tok }));
    expect(third.status).toBe(402);
    expect(providerCalls).toHaveLength(2);
  });

  it("fee credits from memo-tagged fee transfers extend the allowance", async () => {
    const { w, tok } = await token();
    h.rpc.getSignaturesForAddress = () => [{ signature: "s1", err: null, memo: "[18] yield-ai-lp:fee:v1" }, { signature: "s2", err: null, memo: null }];
    h.rpc.getTransaction = () => ({
      meta: {
        err: null,
        preTokenBalances: [{ owner: RECIPIENT, mint: USDC, uiTokenAmount: { amount: "1000000", decimals: 6 } }],
        postTokenBalances: [{ owner: RECIPIENT, mint: USDC, uiTokenAmount: { amount: "1050000", decimals: 6 } }],
      },
    });
    const s = await body(await status(new Request("http://x", { headers: { "x-ylp-session": tok } })));
    expect(s.wallet).toBe(w.address);
    expect(s.allowance.feeTxCount).toBe(1);
    expect(s.allowance.feesPaidUsd).toBeCloseTo(0.05 * 0.99894, 3);
    expect(s.allowance.feeCredits).toBe(4);
    for (let i = 0; i < 6; i += 1) expect((await chat(post(chatBody(), { "x-ylp-session": tok }))).status).toBe(200);
    expect((await chat(post(chatBody(), { "x-ylp-session": tok }))).status).toBe(402);
  });

  it("policy: model allowlist, token cap, tools allowlist, streaming off, unknown fields", async () => {
    const { tok } = await token();
    for (const bad of [
      chatBody({ model: "other/model" }),
      chatBody({ max_tokens: 5000 }),
      chatBody({ max_tokens: undefined }),
      chatBody({ tools: [{ type: "function", function: { name: "web_search" } }] }),
      chatBody({ stream: true }),
      chatBody({ temperature: 0.2, extra: 1 }),
      chatBody({ messages: [{ role: "hacker", content: "x" }] }),
      "not json",
    ]) {
      const r = await chat(post(bad, { "x-ylp-session": tok }));
      expect([400, 403, 413]).toContain(r.status);
    }
    expect(providerCalls).toHaveLength(0);
  });

  it("503 when no provider is configured", async () => {
    h = makeHarness({ FEE_RECIPIENT: RECIPIENT });
    const { tok } = await token();
    expect((await chat(post(chatBody(), { "x-ylp-session": tok }))).status).toBe(503);
  });
});

describe("policy units", () => {
  const models = new Set(["m"]);
  it("standard body", () => {
    expect(checkStandardBody(JSON.stringify({ model: "m", max_tokens: 10, messages: [{ role: "user", content: "hi" }] }), models).ok).toBe(true);
    expect(checkStandardBody(JSON.stringify({ model: "m", max_tokens: 10, messages: [{ role: "user", content: "x".repeat(20_000) }] }), models).ok).toBe(false);
  });
  it("E2EE: ciphertext only", () => {
    const ct = "ab".repeat(72);
    const hdr = new Headers({ "x-encryption-version": "2", "x-signing-algo": "ed25519", "x-client-pub-key": "a".repeat(64), "x-model-pub-key": "b".repeat(64) });
    expect(checkE2eeHeaders(hdr).ok).toBe(true);
    expect(checkE2eeHeaders(new Headers()).ok).toBe(false);
    expect(checkE2eeBody(JSON.stringify({ model: "m", max_tokens: 10, messages: [{ role: "user", content: ct }] }), models).ok).toBe(true);
    expect(checkE2eeBody(JSON.stringify({ model: "m", max_tokens: 10, messages: [{ role: "user", content: "plain" }] }), models).ok).toBe(false);
  });
  it("recipientGains ignores failed txs and other owners", () => {
    expect(recipientGains({ meta: { err: { x: 1 } } }, RECIPIENT)).toEqual({});
    expect(recipientGains({ meta: { err: null, postTokenBalances: [{ owner: "o", mint: USDC, uiTokenAmount: { amount: "5" } }] } }, RECIPIENT)).toEqual({});
  });
});
