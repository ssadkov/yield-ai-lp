import { address, type Address, type Instruction } from "@solana/kit";
import {
  closePositionInstructions,
  harvestPositionInstructions,
  openPositionInstructionsWithTickBounds,
  swapInstructions,
} from "@orca-so/whirlpools";
import { fetchMaybePosition, getPositionAddress } from "@orca-so/whirlpools-client";
import { findAssociatedTokenPda } from "@solana-program/token";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import {
  getInitializableTickIndex,
  priceToTickIndex,
  sqrtPriceToPrice,
  tickIndexToPrice,
  isTickIndexInBounds,
} from "@orca-so/whirlpools-core";
import { amountsForLiquidity, rangeFromHalfWidth, rawToUi, widthPctToLog, WHIRLPOOL_PROGRAM_ID } from "@yield-ai-lp/core";
import type { Deps } from "../deps";
import { HttpError } from "../http";
import { loadPoolContext, loadPoolOverview, type PoolContext } from "../pool";
import { addressOnlySigner, kitRpc, walletNfts, type KitRpc } from "../solana";
import { assertSafe, compileTx, expiresAt, latestBlockhash, MAX_TX_BYTES, normaliseInstructions, type BuiltTx } from "./build";
import { buildFeeInstructions, insertAfterLastWhirlpoolIx, type FeeSummary } from "./fee";

export interface TxResponse {
  transactions: string[];
  summary: Record<string, unknown>;
  expiresAt: string;
  /** Who must sign: the owner (fee payer) and, for opens, the position mint key generated on the device. */
  signers: { feePayer: string; extra: string[] };
  details: Array<{ label: string; bytes: number; programs: string[] }>;
}

function sdkError(e: unknown, what: string): never {
  if (e instanceof HttpError) throw e;
  const msg = e instanceof Error ? e.message : String(e);
  if (/not found|does not exist|AccountNotFound/i.test(msg)) throw new HttpError(404, `${what}: account not found`);
  throw new HttpError(502, `${what} failed: ${msg.slice(0, 200)}`);
}

async function assertOwnsPosition(deps: Deps, owner: string, positionMint: string) {
  let nfts;
  try {
    nfts = await walletNfts(deps, owner);
  } catch {
    throw new HttpError(502, "Solana RPC unavailable");
  }
  if (!nfts.some((n) => n.mint === positionMint)) throw new HttpError(403, "This wallet does not hold that position NFT");
}

async function positionPool(rpc: KitRpc, positionMint: string) {
  const [pda] = await getPositionAddress(address(positionMint));
  const p = await fetchMaybePosition(rpc, pda);
  if (!p.exists || p.programAddress !== WHIRLPOOL_PROGRAM_ID) throw new HttpError(404, "Orca position not found");
  return p;
}

function feeTokens(ctx: PoolContext, feeOwedA: bigint, feeOwedB: bigint) {
  return [
    { mint: ctx.tokenA.mint, symbol: ctx.tokenA.symbol, decimals: ctx.tokenA.decimals, tokenProgram: ctx.tokenA.programId, collectedRaw: feeOwedA, priceUsd: ctx.tokenA.priceUsd },
    { mint: ctx.tokenB.mint, symbol: ctx.tokenB.symbol, decimals: ctx.tokenB.decimals, tokenProgram: ctx.tokenB.programId, collectedRaw: feeOwedB, priceUsd: ctx.tokenB.priceUsd },
  ];
}

const ui = (raw: bigint, d: number) => rawToUi(raw, d);

function respond(deps: Deps, owner: string, txs: BuiltTx[], summary: Record<string, unknown>, extraSigners: string[] = []): TxResponse {
  for (const t of txs) assertSafe(t, owner, extraSigners);
  return {
    transactions: txs.map((t) => t.base64),
    summary,
    expiresAt: expiresAt(deps),
    signers: { feePayer: owner, extra: extraSigners },
    details: txs.map((t) => ({ label: t.label, bytes: t.bytes, programs: t.programs })),
  };
}

/** Collect + Yield AI fee shared by claim and close. */
async function collectWithFee(deps: Deps, owner: string, positionMint: string, kind: "claim" | "close", slippageBps: number) {
  const rpc = kitRpc(deps);
  await assertOwnsPosition(deps, owner, positionMint);
  const pos = await positionPool(rpc, positionMint);
  const ctx = await loadPoolContext(deps, pos.data.whirlpool);
  const authority = addressOnlySigner(owner);
  let built: { instructions: readonly Instruction[]; feesQuote: { feeOwedA: bigint; feeOwedB: bigint }; quote?: { tokenEstA: bigint; tokenEstB: bigint; tokenMinA: bigint; tokenMinB: bigint } };
  try {
    built =
      kind === "claim"
        ? await harvestPositionInstructions(rpc, address(positionMint), { authority })
        : await closePositionInstructions(rpc, address(positionMint), { authority, slippageToleranceBps: slippageBps });
  } catch (e) {
    sdkError(e, kind === "claim" ? "Building the claim" : "Building the close");
  }
  const fee = await buildFeeInstructions(deps, authority, feeTokens(ctx, built.feesQuote.feeOwedA, built.feesQuote.feeOwedB));
  const ixs = insertAfterLastWhirlpoolIx(built.instructions, fee.instructions);
  return { rpc, pos, ctx, built, fee, ixs, authority };
}

function feeShareOf(fee: FeeSummary, mint: string): bigint {
  const t = fee.transfers.find((x) => x.mint === mint);
  return t ? BigInt(t.amountRaw) : 0n;
}

export async function buildClaim(deps: Deps, owner: string, positionMint: string): Promise<TxResponse> {
  const { rpc, ctx, built, fee, ixs } = await collectWithFee(deps, owner, positionMint, "claim", 0);
  const tx = compileTx({ owner, instructions: ixs, blockhash: await latestBlockhash(rpc), computeUnits: 300_000, label: "claim" });
  const { tokenA: A, tokenB: B } = ctx;
  return respond(deps, owner, [tx], {
    action: "claim",
    pool: ctx.address,
    positionMint,
    collected: {
      [A.symbol]: ui(built.feesQuote.feeOwedA, A.decimals),
      [B.symbol]: ui(built.feesQuote.feeOwedB, B.decimals),
    },
    youReceive: {
      [A.symbol]: ui(built.feesQuote.feeOwedA - feeShareOf(fee.summary, A.mint), A.decimals),
      [B.symbol]: ui(built.feesQuote.feeOwedB - feeShareOf(fee.summary, B.mint), B.decimals),
    },
    collectedRaw: { [A.mint]: built.feesQuote.feeOwedA.toString(), [B.mint]: built.feesQuote.feeOwedB.toString() },
    yieldAiFee: fee.summary,
    text: `Claim trading fees and rewards from your ${A.symbol}/${B.symbol} position.`,
  });
}

export async function buildClose(deps: Deps, owner: string, positionMint: string, slippageBps: number): Promise<TxResponse> {
  const { rpc, ctx, built, fee, ixs } = await collectWithFee(deps, owner, positionMint, "close", slippageBps);
  const tx = compileTx({ owner, instructions: ixs, blockhash: await latestBlockhash(rpc), computeUnits: 400_000, label: "close" });
  const { tokenA: A, tokenB: B } = ctx;
  const q = built.quote!;
  return respond(deps, owner, [tx], {
    action: "close",
    pool: ctx.address,
    positionMint,
    withdraw: { [A.symbol]: ui(q.tokenEstA, A.decimals), [B.symbol]: ui(q.tokenEstB, B.decimals) },
    withdrawMin: { [A.symbol]: ui(q.tokenMinA, A.decimals), [B.symbol]: ui(q.tokenMinB, B.decimals) },
    collectedFees: { [A.symbol]: ui(built.feesQuote.feeOwedA, A.decimals), [B.symbol]: ui(built.feesQuote.feeOwedB, B.decimals) },
    collectedRaw: { [A.mint]: built.feesQuote.feeOwedA.toString(), [B.mint]: built.feesQuote.feeOwedB.toString() },
    yieldAiFee: fee.summary,
    slippageBps,
    text: `Withdraw everything from your ${A.symbol}/${B.symbol} position, collect fees and close it (the position rent comes back to you).`,
  });
}

/**
 * The SDK generates its own position-mint keypair. Replace that mint (and the addresses derived from
 * it) with the public key the app generated on the device, so no key ever exists on the server.
 */
export async function rebindPositionMint(ixs: readonly Instruction[], sdkMint: Address, clientMint: Address, owner: Address): Promise<Instruction[]> {
  const [sdkPda] = await getPositionAddress(sdkMint);
  const [clientPda] = await getPositionAddress(clientMint);
  const [sdkAta] = await findAssociatedTokenPda({ owner, mint: sdkMint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS });
  const [clientAta] = await findAssociatedTokenPda({ owner, mint: clientMint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS });
  const map = new Map<string, string>([
    [sdkMint, clientMint],
    [sdkPda, clientPda],
    [sdkAta, clientAta],
  ]);
  const out = normaliseInstructions(ixs, map);
  const flat = JSON.stringify(out.map((i) => i.accounts));
  if (flat.includes(sdkMint) || flat.includes(sdkPda) || flat.includes(sdkAta)) throw new HttpError(500, "position mint rebinding failed");
  return out;
}

export interface OpenParams {
  owner: string;
  pool: string;
  /** Public key of a fresh keypair generated on the device; the app signs with it. */
  positionMint: string;
  tickLower: number;
  tickUpper: number;
  tokenMaxA: bigint;
  tokenMaxB: bigint;
  slippageBps: number;
  /** Single-token deposit: swap part of this token first. */
  singleToken?: "A" | "B";
}

function ratioA(ctx: PoolContext, tl: number, tu: number): number {
  const { a, b } = amountsForLiquidity(10n ** 12n, ctx.whirlpool.sqrtPrice, tl, tu);
  const va = ui(a, ctx.tokenA.decimals) * ctx.price;
  const vb = ui(b, ctx.tokenB.decimals);
  return va + vb > 0 ? va / (va + vb) : 0.5;
}

async function swapFor(rpc: KitRpc, ctx: PoolContext, owner: string, inputMint: string, inputAmount: bigint, slippageBps: number) {
  try {
    return await swapInstructions(rpc, { inputAmount, mint: address(inputMint) }, address(ctx.address), { slippageToleranceBps: slippageBps, signer: addressOnlySigner(owner) });
  } catch (e) {
    sdkError(e, "Building the swap");
  }
}

async function openIxs(rpc: KitRpc, p: OpenParams, tokenMaxA: bigint, tokenMaxB: bigint) {
  let r;
  try {
    r = await openPositionInstructionsWithTickBounds(rpc, address(p.pool), { tokenMaxA, tokenMaxB }, p.tickLower, p.tickUpper, {
      slippageToleranceBps: p.slippageBps,
      funder: addressOnlySigner(p.owner),
      withTokenMetadataExtension: true,
    });
  } catch (e) {
    sdkError(e, "Building the open");
  }
  const instructions = await rebindPositionMint(r.instructions, r.positionMint, address(p.positionMint), address(p.owner));
  return { instructions, initializationCost: r.initializationCost };
}

/** Swap (optional) + open, packed into one transaction when it fits, otherwise two ordered ones. */
async function packSwapOpen(owner: string, bh: Awaited<ReturnType<typeof latestBlockhash>>, swap: readonly Instruction[] | null, open: readonly Instruction[]): Promise<BuiltTx[]> {
  if (swap && swap.length) {
    const one = compileTx({ owner, instructions: [...swap, ...open], blockhash: bh, computeUnits: 700_000, label: "swap + open" });
    if (one.bytes <= MAX_TX_BYTES) return [one];
    return [
      compileTx({ owner, instructions: swap, blockhash: bh, computeUnits: 400_000, label: "swap" }),
      compileTx({ owner, instructions: open, blockhash: bh, computeUnits: 400_000, label: "open" }),
    ];
  }
  return [compileTx({ owner, instructions: open, blockhash: bh, computeUnits: 400_000, label: "open" })];
}

function validateTicks(ctx: PoolContext, tl: number, tu: number) {
  const s = ctx.whirlpool.tickSpacing;
  if (!(tl < tu)) throw new HttpError(400, "tickLower must be below tickUpper");
  if (!isTickIndexInBounds(tl) || !isTickIndexInBounds(tu)) throw new HttpError(400, "ticks out of bounds");
  if (tl % s !== 0 || tu % s !== 0) throw new HttpError(400, `ticks must be multiples of the pool tick spacing (${s})`);
}

export async function buildOpen(deps: Deps, p: OpenParams): Promise<TxResponse> {
  if (p.positionMint === p.owner) throw new HttpError(400, "positionMint must be a fresh key, not the wallet");
  const overview = await loadPoolOverview(deps, p.pool);
  if (overview.guard.verdict === "blocked") throw new HttpError(422, "This pool does not pass the pool guard", { guard: overview.guard });
  const ctx = overview.context;
  validateTicks(ctx, p.tickLower, p.tickUpper);
  const rpc = kitRpc(deps);
  const { tokenA: A, tokenB: B } = ctx;

  let maxA = p.tokenMaxA;
  let maxB = p.tokenMaxB;
  let swap: Awaited<ReturnType<typeof swapFor>> | null = null;
  let swapSummary: Record<string, unknown> | null = null;
  if (p.singleToken) {
    const share = ratioA(ctx, p.tickLower, p.tickUpper);
    if (p.singleToken === "B" && maxB > 0n && share > 0.001) {
      const swapIn = (maxB * BigInt(Math.round(share * 1e6))) / 1_000_000n;
      swap = await swapFor(rpc, ctx, p.owner, B.mint, swapIn, p.slippageBps);
      maxB -= swapIn;
      maxA = swap.quote.tokenMinOut;
      swapSummary = { from: B.symbol, amountIn: ui(swapIn, B.decimals), to: A.symbol, estOut: ui(swap.quote.tokenEstOut, A.decimals), minOut: ui(swap.quote.tokenMinOut, A.decimals), tradeFee: ui(swap.quote.tradeFee, B.decimals) };
    } else if (p.singleToken === "A" && maxA > 0n && share < 0.999) {
      const swapIn = (maxA * BigInt(Math.round((1 - share) * 1e6))) / 1_000_000n;
      swap = await swapFor(rpc, ctx, p.owner, A.mint, swapIn, p.slippageBps);
      maxA -= swapIn;
      maxB = swap.quote.tokenMinOut;
      swapSummary = { from: A.symbol, amountIn: ui(swapIn, A.decimals), to: B.symbol, estOut: ui(swap.quote.tokenEstOut, B.decimals), minOut: ui(swap.quote.tokenMinOut, B.decimals), tradeFee: ui(swap.quote.tradeFee, A.decimals) };
    }
  }
  if (maxA <= 0n && maxB <= 0n) throw new HttpError(400, "Nothing to deposit");
  const open = await openIxs(rpc, p, maxA, maxB);
  const bh = await latestBlockhash(rpc);
  const txs = await packSwapOpen(p.owner, bh, swap ? swap.instructions : null, open.instructions);
  const da = A.decimals;
  const db = B.decimals;
  return respond(
    deps,
    p.owner,
    txs,
    {
      action: "open",
      pool: ctx.address,
      positionMint: p.positionMint,
      range: {
        tickLower: p.tickLower,
        tickUpper: p.tickUpper,
        lowerPrice: tickIndexToPrice(p.tickLower, da, db),
        upperPrice: tickIndexToPrice(p.tickUpper, da, db),
        price: ctx.price,
      },
      depositMax: { [A.symbol]: ui(maxA, da), [B.symbol]: ui(maxB, db) },
      swap: swapSummary,
      rentLamports: open.initializationCost.toString(),
      guard: overview.guard.verdict,
      warnings: overview.guard.checks.concat(overview.guard.tokens.flatMap((t) => t.checks)).filter((c) => c.level === "warn").map((c) => c.text),
      risk: [
        `Below ${tickIndexToPrice(p.tickLower, da, db).toPrecision(6)} ${B.symbol} the position becomes 100 % ${A.symbol}.`,
        `Above ${tickIndexToPrice(p.tickUpper, da, db).toPrecision(6)} ${B.symbol} it becomes 100 % ${B.symbol}.`,
      ],
      text: `Open a ${A.symbol}/${B.symbol} position${swapSummary ? " (swap first, then deposit)" : ""}.`,
    },
    [p.positionMint]
  );
}

export interface RebalanceParams {
  owner: string;
  positionMint: string;
  newPositionMint: string;
  tickLower?: number;
  tickUpper?: number;
  /** New symmetric width (±%) around the current price; default = old width re-centred. */
  widthPct?: number;
  slippageBps: number;
}

/** close → (swap to the new ratio) → open, as ordered unsigned transactions (SPEC §6). */
export async function buildRebalance(deps: Deps, p: RebalanceParams): Promise<TxResponse> {
  if (p.newPositionMint === p.positionMint || p.newPositionMint === p.owner) throw new HttpError(400, "newPositionMint must be a fresh key");
  const closed = await collectWithFee(deps, p.owner, p.positionMint, "close", p.slippageBps);
  const { rpc, ctx, built, fee, pos } = closed;
  const { tokenA: A, tokenB: B } = ctx;
  const s = ctx.whirlpool.tickSpacing;

  let tl = p.tickLower;
  let tu = p.tickUpper;
  if ((tl === undefined || tu === undefined) && p.widthPct !== undefined) {
    const r = rangeFromHalfWidth({ price: ctx.price, halfWidthLog: widthPctToLog(p.widthPct), tickSpacing: s, decimalsA: A.decimals, decimalsB: B.decimals });
    tl = r.tickLower;
    tu = r.tickUpper;
  }
  if (tl === undefined || tu === undefined) {
    // Same width as the old range, re-centred on the current price.
    const halfTicks = Math.round((pos.data.tickUpperIndex - pos.data.tickLowerIndex) / 2);
    const cur = ctx.whirlpool.tickCurrentIndex;
    tl = getInitializableTickIndex(cur - halfTicks, s, false);
    tu = getInitializableTickIndex(cur + halfTicks, s, true);
  }
  validateTicks(ctx, tl, tu);

  const q = built.quote!;
  let amtA = q.tokenMinA + built.feesQuote.feeOwedA - feeShareOf(fee.summary, A.mint);
  let amtB = q.tokenMinB + built.feesQuote.feeOwedB - feeShareOf(fee.summary, B.mint);
  const price = sqrtPriceToPrice(ctx.whirlpool.sqrtPrice, A.decimals, B.decimals);
  const share = ratioA(ctx, tl, tu);
  const valA = ui(amtA, A.decimals) * price;
  const valB = ui(amtB, B.decimals);
  const total = valA + valB;
  const targetA = total * share;
  let swap: Awaited<ReturnType<typeof swapFor>> | null = null;
  let swapSummary: Record<string, unknown> | null = null;
  if (total > 0 && Math.abs(valA - targetA) / total > 0.01) {
    if (valA > targetA) {
      const inA = BigInt(Math.floor(((valA - targetA) / price) * 10 ** A.decimals));
      swap = await swapFor(rpc, ctx, p.owner, A.mint, inA, p.slippageBps);
      amtA -= inA;
      amtB += swap.quote.tokenMinOut;
      swapSummary = { from: A.symbol, amountIn: ui(inA, A.decimals), to: B.symbol, minOut: ui(swap.quote.tokenMinOut, B.decimals), tradeFee: ui(swap.quote.tradeFee, A.decimals) };
    } else {
      const inB = BigInt(Math.floor((targetA - valA) * 10 ** B.decimals));
      swap = await swapFor(rpc, ctx, p.owner, B.mint, inB, p.slippageBps);
      amtB -= inB;
      amtA += swap.quote.tokenMinOut;
      swapSummary = { from: B.symbol, amountIn: ui(inB, B.decimals), to: A.symbol, minOut: ui(swap.quote.tokenMinOut, A.decimals), tradeFee: ui(swap.quote.tradeFee, B.decimals) };
    }
  }
  const open = await openIxs(rpc, { owner: p.owner, pool: ctx.address, positionMint: p.newPositionMint, tickLower: tl, tickUpper: tu, tokenMaxA: amtA, tokenMaxB: amtB, slippageBps: p.slippageBps }, amtA, amtB);
  const bh = await latestBlockhash(rpc);
  const closeTx = compileTx({ owner: p.owner, instructions: closed.ixs, blockhash: bh, computeUnits: 400_000, label: "close" });
  const rest = await packSwapOpen(p.owner, bh, swap ? swap.instructions : null, open.instructions);
  const da = A.decimals;
  const db = B.decimals;
  return respond(
    deps,
    p.owner,
    [closeTx, ...rest],
    {
      action: "rebalance",
      pool: ctx.address,
      oldPositionMint: p.positionMint,
      newPositionMint: p.newPositionMint,
      oldRange: { lowerPrice: tickIndexToPrice(pos.data.tickLowerIndex, da, db), upperPrice: tickIndexToPrice(pos.data.tickUpperIndex, da, db) },
      newRange: { tickLower: tl, tickUpper: tu, lowerPrice: tickIndexToPrice(tl, da, db), upperPrice: tickIndexToPrice(tu, da, db), price },
      expected: {
        afterClose: { [A.symbol]: ui(q.tokenMinA + built.feesQuote.feeOwedA - feeShareOf(fee.summary, A.mint), da), [B.symbol]: ui(q.tokenMinB + built.feesQuote.feeOwedB - feeShareOf(fee.summary, B.mint), db) },
        deposit: { [A.symbol]: ui(amtA, da), [B.symbol]: ui(amtB, db) },
      },
      swap: swapSummary,
      costs: {
        networkFeeLamportsEstimate: String(5000 * (1 + rest.length)),
        rentLamports: open.initializationCost.toString(),
        swapFee: swapSummary ? swapSummary.tradeFee : 0,
      },
      collectedRaw: { [A.mint]: built.feesQuote.feeOwedA.toString(), [B.mint]: built.feesQuote.feeOwedB.toString() },
      yieldAiFee: fee.summary,
      order: ["close", ...rest.map((t) => t.label)],
      text: `Close the old range, ${swapSummary ? "swap to the new ratio, " : ""}and open a new ${A.symbol}/${B.symbol} range around the current price. Sign all, they are sent in order.`,
    },
    [p.newPositionMint]
  );
}

export { priceToTickIndex };
