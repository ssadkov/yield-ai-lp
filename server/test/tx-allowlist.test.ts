import { describe, expect, it } from "vitest";
import { address } from "@solana/kit";
import * as orca from "@orca-so/whirlpools-client";
import { getLockPositionInstruction, getPositionAddress } from "@orca-so/whirlpools-client";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import {
  base64ToBytesSafe,
  checkTransaction,
  collectFeesQuote,
  decodePosition,
  decodeTickArray,
  decodeWhirlpool,
  MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS,
  ORCA_ALLOWED_IX,
  parseTransaction,
  PROGRAMS,
  tickArrayStartIndex,
  tickInArray,
  type ParsedTransaction,
  type TxPolicy,
} from "@yield-ai-lp/core";
import { collectFeesQuote as orcaCollectFeesQuote } from "@orca-so/whirlpools-core";
import { feeShare } from "@/lib/tx/fee";
import { body, CBBTC, makeHarness, USDC } from "./helpers";
import { REC } from "./recorded";
import { POST as claim } from "@/app/api/v1/tx/claim/route";
import { loadRecording } from "./rpc-recording";

/** Every account the recorded mainnet RPC returned, by address (what the phone would read). */
function recordedAccounts(): Map<string, Uint8Array | null> {
  const out = new Map<string, Uint8Array | null>();
  for (const [k, v] of Object.entries(loadRecording("solana-rpc-recording.json"))) {
    const sp = k.indexOf(" ");
    const method = k.slice(0, sp);
    const params = JSON.parse(k.slice(sp + 1));
    const put = (a: string, acc: any) => out.set(a, acc ? new Uint8Array(Buffer.from(acc.data[0], "base64")) : null);
    if (method === "getMultipleAccounts") (params[0] as string[]).forEach((a, i) => put(a, (v as any).value[i]));
    if (method === "getAccountInfo" && Array.isArray((v as any).value?.data)) put(params[0], (v as any).value);
  }
  return out;
}

const hex = (u: Uint8Array) => Buffer.from(u).toString("hex");
const ata = async (o: string, m: string, p: string = TOKEN_PROGRAM_ADDRESS) => (await findAssociatedTokenPda({ owner: address(o), mint: address(m), tokenProgram: address(p) }))[0] as string;
const post = (b: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(b) });

async function claimAndPolicy(): Promise<{ tx: ParsedTransaction; policy: TxPolicy; positionPda: string; collected: Record<string, string> }> {
  makeHarness({ FEE_RECIPIENT: REC.feeRecipient });
  const res = await body(await claim(post({ owner: REC.owner, positionMint: REC.positionMint })));
  const collected = res.summary.collectedRaw as Record<string, string>;
  const positionPda = (await getPositionAddress(address(REC.positionMint)))[0] as string;
  const policy: TxPolicy = {
    owner: REC.owner,
    ownDestinations: [await ata(REC.owner, CBBTC), await ata(REC.owner, USDC)],
    feeDestinations: {
      [await ata(REC.feeRecipient, CBBTC)]: { mint: CBBTC, maxRaw: feeShare(BigInt(collected[CBBTC]!), 1000) },
      [await ata(REC.feeRecipient, USDC)]: { mint: USDC, maxRaw: feeShare(BigInt(collected[USDC]!), 1000) },
    },
    expectedPool: REC.pool,
    expectedPositionRefs: [REC.positionMint, positionPda],
  };
  return { tx: parseTransaction(base64ToBytesSafe(res.transactions[0])), policy, positionPda, collected };
}

describe("Orca instruction allowlist (SPEC §7)", () => {
  it("every allowlisted discriminator is the Orca client's constant of that name", () => {
    for (const [h, name] of Object.entries(ORCA_ALLOWED_IX)) {
      const constant = (orca as Record<string, unknown>)[`${name.toUpperCase()}_DISCRIMINATOR`];
      expect(constant, name).toBeInstanceOf(Uint8Array);
      expect(hex(constant as Uint8Array), name).toBe(h);
    }
  });

  it("position lock, locked transfer and range reset are not on the list", () => {
    for (const n of ["LOCK_POSITION", "TRANSFER_LOCKED_POSITION", "RESET_POSITION_RANGE"]) {
      const d = (orca as Record<string, unknown>)[`${n}_DISCRIMINATOR`] as Uint8Array;
      expect(d, n).toBeInstanceOf(Uint8Array);
      expect(ORCA_ALLOWED_IX[hex(d)], n).toBeUndefined();
    }
  });

  it("a claim with an extra lock_position on the user's own position is blocked", async () => {
    const { tx, policy, positionPda } = await claimAndPolicy();
    expect(checkTransaction(tx, policy).violations).toEqual([]);
    const owner = { address: address(REC.owner) } as never;
    const lock = getLockPositionInstruction({
      funder: owner,
      positionAuthority: owner,
      position: address(positionPda),
      positionMint: address(REC.positionMint),
      positionTokenAccount: address(await ata(REC.owner, REC.positionMint, TOKEN_2022_PROGRAM_ADDRESS)),
      lockConfig: address("11111111111111111111111111111112"),
      whirlpool: address(REC.pool),
      lockType: orca.LockType.Permanent,
    } as never);
    const injected: ParsedTransaction = {
      ...tx,
      instructions: [...tx.instructions, { programId: PROGRAMS.whirlpool, accounts: lock.accounts.map((a) => a.address as string), data: new Uint8Array(lock.data) }],
    };
    const r = checkTransaction(injected, policy);
    expect(r.ok).toBe(false);
    expect(r.violations.join(" ")).toMatch(/Orca instruction e33e02fcf70aabb9 is not allowed/);
  });
});

describe("compute budget caps (SPEC §7)", () => {
  it("a priority fee above the cap and unknown compute budget instructions are blocked", async () => {
    const { tx, policy } = await claimAndPolicy();
    const price = tx.instructions.findIndex((ix) => ix.programId === PROGRAMS.computeBudget && ix.data[0] === 3);
    expect(price).toBeGreaterThanOrEqual(0);
    const data = new Uint8Array(9);
    data[0] = 3;
    new DataView(data.buffer).setBigUint64(1, MAX_COMPUTE_UNIT_PRICE_MICROLAMPORTS * 1000n, true);
    const ixs = tx.instructions.slice();
    ixs[price] = { ...ixs[price]!, data };
    const r = checkTransaction({ ...tx, instructions: ixs }, policy);
    expect(r.violations.join(" ")).toMatch(/priority fee .* above the allowed maximum/);

    const heap = { programId: PROGRAMS.computeBudget, accounts: [], data: new Uint8Array([1, 0, 0, 4, 0]) };
    const r2 = checkTransaction({ ...tx, instructions: [heap, ...tx.instructions] }, policy);
    expect(r2.violations.join(" ")).toMatch(/compute budget instruction 1 is not allowed/);

    const dup = tx.instructions[price]!;
    const r3 = checkTransaction({ ...tx, instructions: [dup, ...tx.instructions] }, policy);
    expect(r3.violations.join(" ")).toMatch(/duplicate compute budget/);
  });
});

describe("fee quote from raw accounts (used by the phone to cap the Yield AI fee)", () => {
  it("matches @orca-so/whirlpools-core and the server's SDK quote on recorded mainnet data", async () => {
    const { collected, positionPda } = await claimAndPolicy();
    const accs = recordedAccounts();
    const poolData = accs.get(REC.pool)!;
    const posData = accs.get(positionPda)!;
    const w = decodeWhirlpool(poolData, REC.pool);
    const p = decodePosition(posData, positionPda);
    const starts = [tickArrayStartIndex(p.tickLowerIndex, w.tickSpacing), tickArrayStartIndex(p.tickUpperIndex, w.tickSpacing)];
    const taAddrs = await Promise.all(starts.map(async (s) => (await orca.getTickArrayAddress(address(REC.pool), s))[0] as string));
    const loArr = decodeTickArray(accs.get(taAddrs[0]!)!);
    const upArr = decodeTickArray(accs.get(taAddrs[1]!)!);
    expect(loArr.whirlpool).toBe(REC.pool);
    expect(loArr.startTickIndex).toBe(starts[0]);
    const lower = tickInArray(loArr, p.tickLowerIndex, w.tickSpacing);
    const upper = tickInArray(upArr, p.tickUpperIndex, w.tickSpacing);
    const ours = collectFeesQuote({
      tickCurrentIndex: w.tickCurrentIndex,
      feeGrowthGlobalA: w.feeGrowthGlobalA,
      feeGrowthGlobalB: w.feeGrowthGlobalB,
      liquidity: p.liquidity,
      tickLowerIndex: p.tickLowerIndex,
      tickUpperIndex: p.tickUpperIndex,
      feeGrowthCheckpointA: p.feeGrowthCheckpointA,
      feeGrowthCheckpointB: p.feeGrowthCheckpointB,
      feeOwedA: p.feeOwedA,
      feeOwedB: p.feeOwedB,
      lower,
      upper,
    });
    expect(ours.feeOwedA.toString()).toBe(collected[w.tokenMintA]);
    expect(ours.feeOwedB.toString()).toBe(collected[w.tokenMintB]);

    // Same numbers from Orca's own core library with the SDK-decoded accounts.
    const decodedTick = (t: typeof lower) => ({ initialized: t.initialized, liquidityNet: 0n, liquidityGross: 0n, feeGrowthOutsideA: t.feeGrowthOutsideA, feeGrowthOutsideB: t.feeGrowthOutsideB, rewardGrowthsOutside: [0n, 0n, 0n] });
    const pool = orca.getWhirlpoolDecoder().decode(poolData);
    const pos = orca.getPositionDecoder().decode(posData);
    const q = orcaCollectFeesQuote(pool as never, pos as never, decodedTick(lower) as never, decodedTick(upper) as never);
    expect(q.feeOwedA).toBe(ours.feeOwedA);
    expect(q.feeOwedB).toBe(ours.feeOwedB);
  });
});
