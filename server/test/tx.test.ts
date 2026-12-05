import { beforeEach, describe, expect, it } from "vitest";
import { address } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { getPositionAddress } from "@orca-so/whirlpools-client";
import { base64ToBytesSafe, checkTransaction, parseTransaction, PROGRAMS } from "@yield-ai-lp/core";
import { body, CBBTC, makeHarness, USDC, type Harness } from "./helpers";
import { REC } from "./recorded";
import { POST as claim } from "@/app/api/v1/tx/claim/route";
import { POST as close } from "@/app/api/v1/tx/close/route";
import { POST as open } from "@/app/api/v1/tx/open/route";
import { POST as rebalance } from "@/app/api/v1/tx/rebalance/route";
import { feeShare, insertAfterLastWhirlpoolIx } from "@/lib/tx/fee";

const post = (b: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(b) });
const ata = async (owner: string, mint: string) => (await findAssociatedTokenPda({ owner: address(owner), mint: address(mint), tokenProgram: TOKEN_PROGRAM_ADDRESS }))[0] as string;

let h: Harness;
let recipientAtas: { cbbtc: string; usdc: string };
let ownerAtas: string[];
beforeEach(async () => {
  h = makeHarness({ FEE_RECIPIENT: REC.feeRecipient });
  recipientAtas = { cbbtc: await ata(REC.feeRecipient, CBBTC), usdc: await ata(REC.feeRecipient, USDC) };
  ownerAtas = [await ata(REC.owner, CBBTC), await ata(REC.owner, USDC)];
});

function policy(extra: Partial<Parameters<typeof checkTransaction>[1]> = {}, quoted?: { a: bigint; b: bigint }) {
  return {
    owner: REC.owner,
    ownDestinations: ownerAtas,
    feeDestinations: quoted
      ? {
          [recipientAtas.cbbtc]: { mint: CBBTC, maxRaw: feeShare(quoted.a, 1000) },
          [recipientAtas.usdc]: { mint: USDC, maxRaw: feeShare(quoted.b, 1000) },
        }
      : {},
    expectedPool: REC.pool,
    ...extra,
  };
}

describe("POST /api/v1/tx/claim", () => {
  it("builds one unsigned tx: owner pays and signs, allowlisted programs, fee to the recipient ATA + memo", async () => {
    const res = await claim(post({ owner: REC.owner, positionMint: REC.positionMint }));
    expect(res.status).toBe(200);
    const b = await body(res);
    expect(b.transactions).toHaveLength(1);
    expect(b.signers).toEqual({ feePayer: REC.owner, extra: [] });
    const tx = parseTransaction(base64ToBytesSafe(b.transactions[0]));
    expect(tx.feePayer).toBe(REC.owner);
    expect(tx.signers).toEqual([REC.owner]);
    expect(tx.bytes).toBeLessThanOrEqual(1232);
    const fee = b.summary.yieldAiFee;
    expect(fee.active).toBe(true);
    expect(fee.bps).toBe(1000);
    // Quoted fees → expected max shares
    const collected = b.summary.collected;
    expect(collected.cbBTC + collected.USDC).toBeGreaterThan(0);
    const memoIx = tx.instructions.find((i) => i.programId === PROGRAMS.memo);
    if (fee.transfers.length > 0) {
      expect(new TextDecoder().decode(memoIx!.data)).toBe("yield-ai-lp:fee:v1");
      for (const t of fee.transfers) expect([recipientAtas.cbbtc, recipientAtas.usdc]).toContain(t.destination);
    } else {
      expect(memoIx).toBeUndefined();
    }
    // the app-side check passes with the server's quoted amounts
    const quotedA = BigInt(Math.round(collected.cbBTC * 1e8));
    const quotedB = BigInt(Math.round(collected.USDC * 1e6));
    const pos = (await getPositionAddress(address(REC.positionMint)))[0] as string;
    const check = checkTransaction(tx, policy({ expectedPositionRefs: [REC.positionMint, pos] }, { a: quotedA + 1n, b: quotedB + 1n }));
    expect(check.violations).toEqual([]);
    // Orca instructions come before the fee transfers
    const firstFee = tx.instructions.findIndex((i) => i.programId === PROGRAMS.token && i.data[0] === 12);
    const lastOrca = tx.instructions.map((i) => i.programId).lastIndexOf(PROGRAMS.whirlpool);
    if (firstFee >= 0) expect(firstFee).toBeGreaterThan(lastOrca);
  });

  it("FEE_BPS=0 → no fee instructions at all", async () => {
    h = makeHarness({ FEE_RECIPIENT: REC.feeRecipient, FEE_BPS: "0" });
    const b = await body(await claim(post({ owner: REC.owner, positionMint: REC.positionMint })));
    const tx = parseTransaction(base64ToBytesSafe(b.transactions[0]));
    expect(tx.instructions.some((i) => i.programId === PROGRAMS.memo)).toBe(false);
    expect(tx.instructions.some((i) => (i.programId === PROGRAMS.token) && i.data[0] === 12)).toBe(false);
    expect(b.summary.yieldAiFee.active).toBe(false);
  });

  it("no FEE_RECIPIENT → no fee instructions, says why", async () => {
    h = makeHarness({});
    const b = await body(await claim(post({ owner: REC.owner, positionMint: REC.positionMint })));
    const tx = parseTransaction(base64ToBytesSafe(b.transactions[0]));
    expect(tx.instructions.some((i) => i.programId === PROGRAMS.memo)).toBe(false);
    expect(b.summary.yieldAiFee.text).toMatch(/no fee recipient/);
  });

  it("recipient without a token account → that token is skipped (user never pays our rent)", async () => {
    const real = h.deps.reader.getAccounts.bind(h.deps.reader);
    h.deps.reader.getAccounts = async (addrs: string[]) =>
      addrs.includes(recipientAtas.cbbtc) || addrs.includes(recipientAtas.usdc) ? addrs.map(() => null) : real(addrs);
    const b = await body(await claim(post({ owner: REC.owner, positionMint: REC.positionMint })));
    expect(b.summary.yieldAiFee.transfers).toEqual([]);
    expect(b.summary.yieldAiFee.skipped.map((s: any) => s.reason)).toEqual([
      expect.stringMatching(/no token account/),
      expect.stringMatching(/no token account/),
    ]);
    const tx = parseTransaction(base64ToBytesSafe(b.transactions[0]));
    expect(tx.instructions.some((i) => i.programId === PROGRAMS.memo)).toBe(false);
  });

  it("claim fee transfers are exactly floor(10 % of quoted fees) to the recipient ATAs", async () => {
    const b = await body(await claim(post({ owner: REC.owner, positionMint: REC.positionMint })));
    const t = b.summary.yieldAiFee.transfers;
    expect(t).toHaveLength(2);
    const quotedA = BigInt(Math.round(b.summary.collected.cbBTC * 1e8));
    expect(BigInt(t[0].amountRaw)).toBe(feeShare(quotedA, 1000));
    expect(t.map((x: any) => x.destination).sort()).toEqual([recipientAtas.cbbtc, recipientAtas.usdc].sort());
    expect(b.summary.yieldAiFee.text).toMatch(/pays for your AI assistant/);
  });

  it("the app-side check rejects a tampered destination or an inflated share", async () => {
    const b = await body(await claim(post({ owner: REC.owner, positionMint: REC.positionMint })));
    const tx = parseTransaction(base64ToBytesSafe(b.transactions[0]));
    const strict = checkTransaction(tx, policy({}, { a: 1n, b: 1n }));
    expect(strict.ok).toBe(false);
    expect(strict.violations.join(" ")).toMatch(/exceeds/);
    const wrongRecipient = checkTransaction(tx, { owner: REC.owner, ownDestinations: ownerAtas, feeDestinations: {} });
    expect(wrongRecipient.violations.join(" ")).toMatch(/unknown account/);
    const otherOwner = checkTransaction(tx, { owner: REC.feeRecipient });
    expect(otherOwner.violations.join(" ")).toMatch(/fee payer/);
  });

  it("403 when the wallet does not hold the position NFT; 400 on bad input", async () => {
    h.rpc.getTokenAccountsByOwner = () => ({ context: { slot: 1 }, value: [] });
    expect((await claim(post({ owner: REC.owner, positionMint: REC.positionMint }))).status).toBe(403);
    expect((await claim(post({ owner: "x", positionMint: REC.positionMint }))).status).toBe(400);
    expect((await claim(post({ owner: REC.owner, positionMint: REC.positionMint, extra: 1 }))).status).toBe(400);
  });
});

describe("POST /api/v1/tx/close", () => {
  it("withdraw + collect + close in one tx with the fee", async () => {
    const b = await body(await close(post({ owner: REC.owner, positionMint: REC.positionMint, slippageBps: 50 })));
    expect(b.transactions).toHaveLength(1);
    const tx = parseTransaction(base64ToBytesSafe(b.transactions[0]));
    expect(tx.signers).toEqual([REC.owner]);
    expect(tx.bytes).toBeLessThanOrEqual(1232);
    expect(b.summary.withdraw.cbBTC + b.summary.withdraw.USDC).toBeGreaterThan(0);
    for (const ix of tx.instructions) expect(Object.values(PROGRAMS)).toContain(ix.programId);
  });
});

describe("POST /api/v1/tx/open", () => {
  const base = { owner: REC.owner, pool: REC.pool, positionMint: REC.newMint, tickLower: REC.tickLower, tickUpper: REC.tickUpper, slippageBps: 50 };

  it("both tokens: the device-generated mint is the only extra signer; no SDK keypair left", async () => {
    const res = await open(post({ ...base, tokenMaxA: "100000", tokenMaxB: "50000000" }));
    expect(res.status).toBe(200);
    const b = await body(res);
    expect(b.signers).toEqual({ feePayer: REC.owner, extra: [REC.newMint] });
    expect(b.transactions).toHaveLength(1);
    const tx = parseTransaction(base64ToBytesSafe(b.transactions[0]));
    expect(tx.feePayer).toBe(REC.owner);
    expect(new Set(tx.signers)).toEqual(new Set([REC.owner, REC.newMint]));
    expect(tx.bytes).toBeLessThanOrEqual(1232);
    const pda = (await getPositionAddress(address(REC.newMint)))[0] as string;
    expect(tx.staticKeys).toContain(pda);
    const check = checkTransaction(tx, policy({ extraSigners: [REC.newMint], expectedPositionRefs: [REC.newMint, pda] }));
    expect(check.violations).toEqual([]);
    expect(b.summary.range.lowerPrice).toBeLessThan(b.summary.range.upperPrice);
  });

  it("USDC only: swap of the right share first, then open (one or two ordered txs)", async () => {
    const b = await body(await open(post({ ...base, tokenMaxB: "100000000", singleToken: "B" })));
    expect(b.summary.swap.from).toBe("USDC");
    expect(b.summary.swap.to).toBe("cbBTC");
    expect(b.summary.swap.amountIn).toBeGreaterThan(0);
    expect(b.summary.swap.amountIn).toBeLessThan(100);
    expect(b.transactions.length).toBeGreaterThanOrEqual(1);
    expect(b.transactions.length).toBeLessThanOrEqual(2);
    const pda = (await getPositionAddress(address(REC.newMint)))[0] as string;
    const pol = policy({ extraSigners: [REC.newMint], expectedPositionRefs: [REC.newMint, pda] });
    const checks = [];
    for (const t of b.transactions) {
      const tx = parseTransaction(base64ToBytesSafe(t));
      expect(tx.feePayer).toBe(REC.owner);
      expect(tx.bytes).toBeLessThanOrEqual(1232);
      for (const s of tx.signers) expect([REC.owner, REC.newMint]).toContain(s);
      checks.push(checkTransaction(tx, pol));
    }
    // Found on the emulator 2026-12-05: the swap-only first tx was blocked for not touching the position.
    for (const c of checks) expect(c.violations).toEqual([]);
    expect(checks.some((c) => c.referencesPosition)).toBe(true);
    if (checks.length === 2) expect(checks[0]!.referencesPosition).toBe(false);
  });

  it("validates ticks and amounts", async () => {
    expect((await open(post({ ...base, tokenMaxA: "0", tokenMaxB: "0" }))).status).toBe(400);
    expect((await open(post({ ...base, tickLower: 62800, tickUpper: 60800, tokenMaxB: "1" }))).status).toBe(400);
    expect((await open(post({ ...base, tickLower: 60801, tokenMaxB: "1" }))).status).toBe(400); // not a multiple of 4
    expect((await open(post({ ...base, positionMint: REC.owner, tokenMaxB: "1" }))).status).toBe(400);
    expect((await open(post({ ...base, tokenMaxB: "99999999999999999999999" }))).status).toBe(400);
  });
});

describe("POST /api/v1/tx/rebalance", () => {
  it("close → (swap) → open, ordered, same owner, fee only in the close", async () => {
    const res = await rebalance(post({ owner: REC.owner, positionMint: REC.positionMint, newPositionMint: REC.newMint, slippageBps: 50 }));
    expect(res.status).toBe(200);
    const b = await body(res);
    expect(b.summary.order[0]).toBe("close");
    expect(b.transactions.length).toBeGreaterThanOrEqual(2);
    expect(b.summary.newRange.lowerPrice).toBeLessThan(b.summary.newRange.price);
    expect(b.summary.newRange.upperPrice).toBeGreaterThan(b.summary.newRange.price);
    const txs = b.transactions.map((t: string) => parseTransaction(base64ToBytesSafe(t)));
    for (const tx of txs) {
      expect(tx.feePayer).toBe(REC.owner);
      expect(tx.bytes).toBeLessThanOrEqual(1232);
    }
    const memoTxs = txs.filter((tx: any) => tx.instructions.some((i: any) => i.programId === PROGRAMS.memo));
    expect(memoTxs.length).toBeLessThanOrEqual(1);
    if (memoTxs.length) expect(memoTxs[0]).toBe(txs[0]);
  });
  it("rejects reusing the old mint", async () => {
    expect((await rebalance(post({ owner: REC.owner, positionMint: REC.positionMint, newPositionMint: REC.positionMint }))).status).toBe(400);
  });
});

describe("fee helpers", () => {
  it("floor share and placement", () => {
    expect(feeShare(999n, 1000)).toBe(99n);
    expect(feeShare(0n, 1000)).toBe(0n);
    expect(feeShare(100n, 0)).toBe(0n);
    const ix = (p: string) => ({ programAddress: p, accounts: [], data: new Uint8Array() }) as any;
    const out = insertAfterLastWhirlpoolIx([ix("a"), ix(PROGRAMS.whirlpool), ix("close")], [ix("fee")]);
    expect(out.map((i: any) => i.programAddress)).toEqual(["a", PROGRAMS.whirlpool, "fee", "close"]);
  });
});
