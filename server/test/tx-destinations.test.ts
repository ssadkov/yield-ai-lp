import { describe, expect, it } from "vitest";
import { address } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import { getOracleAddress, getPositionAddress } from "@orca-so/whirlpools-client";
import { base58Decode, base64ToBytesSafe, checkTransaction, decodeWhirlpool, parseTransaction } from "@yield-ai-lp/core";
import { feeShare } from "@/lib/tx/fee";
import { body, CBBTC, makeHarness, USDC } from "./helpers";
import { REC } from "./recorded";
import { loadRecording } from "./rpc-recording";
import { POST as claim } from "@/app/api/v1/tx/claim/route";
import { POST as close } from "@/app/api/v1/tx/close/route";
import { POST as open } from "@/app/api/v1/tx/open/route";
import { POST as rebalance } from "@/app/api/v1/tx/rebalance/route";

/** Owner program of every account the recorded mainnet RPC returned (what the phone would read). */
function ownersFromRecording(): Record<string, string | null> {
  const rec = loadRecording("solana-rpc-recording.json");
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(rec)) {
    const sp = k.indexOf(" ");
    const method = k.slice(0, sp);
    const params = JSON.parse(k.slice(sp + 1));
    if (method === "getMultipleAccounts") (params[0] as string[]).forEach((a, i) => (out[a] = ((v as any).value[i]?.owner as string) ?? null));
    if (method === "getAccountInfo") out[params[0]] = ((v as any).value?.owner as string) ?? null;
  }
  return out;
}

const ata = async (o: string, m: string, p: string = TOKEN_PROGRAM_ADDRESS) => (await findAssociatedTokenPda({ owner: address(o), mint: address(m), tokenProgram: address(p) }))[0] as string;
const post = (b: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(b) });

async function policyFor(positionMints: string[], extra: string[], collected?: Record<string, string>) {
  const owners = ownersFromRecording();
  const h = makeHarness();
  const [acc] = await h.deps.reader.getAccounts([REC.pool]);
  const w = decodeWhirlpool(acc!.data, REC.pool);
  const refs: string[] = [];
  // Vaults from the pool account and the oracle PDA (derived; it may not exist for non-adaptive pools).
  const known: string[] = [w.tokenVaultA, w.tokenVaultB, (await getOracleAddress(address(REC.pool)))[0]];
  for (const m of positionMints) {
    refs.push(m, (await getPositionAddress(address(m)))[0]);
    known.push(await ata(REC.owner, m, TOKEN_2022_PROGRAM_ADDRESS));
  }
  const feeDestinations: Record<string, { mint: string; maxRaw: bigint }> = {};
  if (collected) {
    feeDestinations[await ata(REC.feeRecipient, CBBTC)] = { mint: CBBTC, maxRaw: feeShare(BigInt(collected[CBBTC] ?? "0"), 1000) };
    feeDestinations[await ata(REC.feeRecipient, USDC)] = { mint: USDC, maxRaw: feeShare(BigInt(collected[USDC] ?? "0"), 1000) };
  }
  return {
    owner: REC.owner,
    extraSigners: extra,
    ownDestinations: [await ata(REC.owner, CBBTC), await ata(REC.owner, USDC)],
    feeDestinations,
    expectedPool: REC.pool,
    expectedPositionRefs: refs,
    knownAccounts: known,
    accountOwners: owners,
  };
}

describe("writable accounts in Orca instructions (redirect protection)", () => {
  it("claim, close, open and rebalance pass with owners read from chain", async () => {
    makeHarness({ FEE_RECIPIENT: REC.feeRecipient });
    const c = await body(await claim(post({ owner: REC.owner, positionMint: REC.positionMint })));
    const cl = await body(await close(post({ owner: REC.owner, positionMint: REC.positionMint })));
    const op = await body(await open(post({ owner: REC.owner, pool: REC.pool, positionMint: REC.newMint, tickLower: REC.tickLower, tickUpper: REC.tickUpper, tokenMaxA: "100000", tokenMaxB: "50000000" })));
    const rb = await body(await rebalance(post({ owner: REC.owner, positionMint: REC.positionMint, newPositionMint: REC.newMint })));
    const cases: Array<[any, string[], string[]]> = [
      [c, [REC.positionMint], []],
      [cl, [REC.positionMint], []],
      [op, [REC.newMint], [REC.newMint]],
      [rb, [REC.positionMint, REC.newMint], [REC.newMint]],
    ];
    for (const [res, mints, extra] of cases) {
      const pol = await policyFor(mints, extra, res.summary.collectedRaw);
      for (const t of res.transactions) {
        const r = checkTransaction(parseTransaction(base64ToBytesSafe(t)), pol);
        expect(r.violations, res.summary.action).toEqual([]);
      }
    }
  });

  it("a server that redirects the collected tokens to someone else's token account is caught", async () => {
    makeHarness({ FEE_RECIPIENT: REC.feeRecipient });
    const c = await body(await close(post({ owner: REC.owner, positionMint: REC.positionMint })));
    const bytes = base64ToBytesSafe(c.transactions[0]);
    const tx = parseTransaction(bytes);
    // Swap the owner's USDC account for a foreign USDC account (the fee recipient's) inside the message.
    const mine = await ata(REC.owner, USDC);
    const foreign = await ata(REC.feeRecipient, USDC);
    const idx = tx.staticKeys.indexOf(mine);
    expect(idx).toBeGreaterThan(0);
    const keysStart = tx.messageOffset + 1 + 3 + 1; // version byte, header, compact key count (< 128)
    const tampered = bytes.slice();
    tampered.set(base58Decode(foreign), keysStart + 32 * idx);
    const pol = await policyFor([REC.positionMint], [], c.summary.collectedRaw);
    pol.feeDestinations = {}; // the foreign account is not an allowed fee destination here
    const r = checkTransaction(parseTransaction(tampered), pol);
    expect(r.ok).toBe(false);
    expect(r.violations.join(" ")).toMatch(/foreign account|unknown account/);
  });
});
