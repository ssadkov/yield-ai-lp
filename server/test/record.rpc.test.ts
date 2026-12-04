/**
 * Records read-only mainnet RPC traffic of the positions + tx builders into
 * fixtures/solana-rpc-recording.json. Run manually: RECORD=1 npx vitest run test/record.rpc.test.ts
 * Nothing is signed or sent: the builders only read accounts and a blockhash.
 */
import { describe, it } from "vitest";
import { makeHarness } from "./helpers";
import { rpcKey, saveRecording, type Recording } from "./rpc-recording";
import { REC } from "./recorded";
import { loadWalletPositions } from "@/lib/positions";
import { buildClaim, buildClose, buildOpen, buildRebalance } from "@/lib/tx/actions";

const run = process.env.RECORD === "1" ? describe : describe.skip;

run("record mainnet RPC", () => {
  it("records", async () => {
    const h = makeHarness({ FEE_RECIPIENT: REC.feeRecipient });
    const rec: Recording = {};
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const upstream = "https://api.mainnet-beta.solana.com";
    const base = h.deps.fetch;
    const recordingFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith("https://rpc.test")) return base(input, init);
      const { method, params } = JSON.parse(String(init?.body));
      const key = rpcKey(method, params);
      if (key in rec) return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: rec[key] }), { status: 200 });
      for (let i = 0; i < 8; i += 1) {
        await sleep(400);
        const res = await fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body: String(init?.body) });
        const text = await res.text();
        if (res.status === 429 || text.includes('"code": 429') || text.includes('"code":429')) {
          await sleep(2000 * (i + 1));
          continue;
        }
        const j = JSON.parse(text);
        if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
        rec[key] = j.result;
        return new Response(text, { status: 200 });
      }
      throw new Error(`rate limited: ${method}`);
    }) as typeof fetch;
    h.deps.fetch = recordingFetch;
    (h.deps.reader as unknown as { fetchFn: typeof fetch }).fetchFn = recordingFetch;

    const loaded = await loadWalletPositions(h.deps, REC.owner);
    console.log("positions", loaded.length);
    await buildClaim(h.deps, REC.owner, REC.positionMint);
    await buildClose(h.deps, REC.owner, REC.positionMint, 50);
    await buildOpen(h.deps, { owner: REC.owner, pool: REC.pool, positionMint: REC.newMint, tickLower: REC.tickLower, tickUpper: REC.tickUpper, tokenMaxA: 0n, tokenMaxB: 100_000_000n, singleToken: "B", slippageBps: 50 });
    await buildOpen(h.deps, { owner: REC.owner, pool: REC.pool, positionMint: REC.newMint, tickLower: REC.tickLower, tickUpper: REC.tickUpper, tokenMaxA: 100_000n, tokenMaxB: 50_000_000n, slippageBps: 50 });
    await buildRebalance(h.deps, { owner: REC.owner, positionMint: REC.positionMint, newPositionMint: REC.newMint, slippageBps: 50 });
    saveRecording("solana-rpc-recording.json", rec);
    console.log("recorded", Object.keys(rec).length, "calls");
  }, 600_000);
});
