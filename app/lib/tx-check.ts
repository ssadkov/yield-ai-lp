import { address, getAddressEncoder, getProgramDerivedAddress } from '@solana/kit'
import {
  base64ToBytesSafe,
  checkTransaction,
  parseTransaction,
  PROGRAMS,
  type ParsedTransaction,
  type TxCheckResult,
  type TxPolicy,
} from '@core/tx/inspect'
import { decodePosition, decodeWhirlpool, type WhirlpoolAccount } from '@core/chain/accounts'
import { collectFeesQuote, decodeTickArray, tickArrayStartIndex, tickInArray } from '@core/chain/fees'
import { AppConfig } from '@/constants/app-config'
import type { TxResponse } from './types'

const WSOL = 'So11111111111111111111111111111111111111112'

export async function findAta(owner: string, mint: string, tokenProgram: string): Promise<string> {
  const enc = getAddressEncoder()
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(PROGRAMS.ata),
    seeds: [enc.encode(address(owner)), enc.encode(address(tokenProgram)), enc.encode(address(mint))],
  })
  return pda
}

export async function positionPda(positionMint: string): Promise<string> {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(PROGRAMS.whirlpool),
    seeds: ['position', getAddressEncoder().encode(address(positionMint))],
  })
  return pda
}

export type ReadAccounts = (addrs: string[]) => Promise<Array<{ owner: string; data: Uint8Array } | null>>

export async function oraclePda(pool: string): Promise<string> {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(PROGRAMS.whirlpool),
    seeds: ['oracle', getAddressEncoder().encode(address(pool))],
  })
  return pda
}

export async function tickArrayPda(pool: string, startTickIndex: number): Promise<string> {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(PROGRAMS.whirlpool),
    seeds: ['tick_array', getAddressEncoder().encode(address(pool)), String(startTickIndex)],
  })
  return pda
}

/**
 * The phone's own RPC may be a few slots behind the server's, and fees only grow, so the cap gets a
 * 2 % margin on top of the on-chain quote (at a 10 % fee: at most 0.2 % of the claimed fees).
 */
export const FEE_CAP_MARGIN_PCT = 2n

export interface CheckContext {
  /**
   * Reads accounts from the phone's own RPC. Used to learn the pool vaults, the owner program of
   * every writable account in Orca instructions (so a server cannot redirect withdrawn tokens), and
   * the uncollected fees of the position (so the Yield AI fee cap never comes from the server).
   * Without it, no fee transfer is allowed at all.
   */
  readAccounts?: ReadAccounts
  owner: string
  pool: string
  tokenMints: string[]
  /** Position mints this action touches (old and/or new); their PDAs are added automatically. */
  positionMints: string[]
  /** Device-generated signers (the new position mint for open/rebalance). */
  extraSigners: string[]
  feeRecipient?: string
  feeBpsMax?: number
}

/**
 * SPEC §7/§8 policy for one action: built only from what the device knows or the user sees. Fee
 * destinations start with a zero cap; `addAccountFacts` raises it to the share of the fees the
 * phone itself computed from chain.
 */
export async function buildPolicy(ctx: CheckContext): Promise<TxPolicy> {
  const recipient = ctx.feeRecipient ?? AppConfig.feeRecipient
  const bpsMax = ctx.feeBpsMax ?? AppConfig.feeBpsMax
  const programs = [PROGRAMS.token, PROGRAMS.token2022]
  const own: string[] = []
  for (const mint of [...ctx.tokenMints, WSOL]) for (const p of programs) own.push(await findAta(ctx.owner, mint, p))
  const feeDestinations: NonNullable<TxPolicy['feeDestinations']> = {}
  if (recipient && bpsMax > 0) {
    for (const mint of ctx.tokenMints) {
      for (const p of programs) feeDestinations[await findAta(recipient, mint, p)] = { mint, maxRaw: 0n }
    }
  }
  const refs: string[] = []
  for (const m of ctx.positionMints) refs.push(m, await positionPda(m))
  return {
    owner: ctx.owner,
    extraSigners: ctx.extraSigners,
    ownDestinations: own,
    feeDestinations,
    expectedPool: ctx.pool,
    expectedPositionRefs: refs,
  }
}

export interface CheckedTx {
  parsed: ParsedTransaction
  result: TxCheckResult
  bytes: Uint8Array
}

/** Parse and check every transaction of a server response; any violation blocks signing. */
export async function checkResponse(
  res: TxResponse,
  ctx: CheckContext,
): Promise<{ ok: boolean; txs: CheckedTx[]; violations: string[]; feeCapRaw: Record<string, bigint> }> {
  const policy = await buildPolicy(ctx)
  const txs: CheckedTx[] = []
  const violations: string[] = []
  if (ctx.readAccounts) {
    try {
      await addAccountFacts(policy, res, ctx)
    } catch {
      violations.push('could not read the accounts on-chain to verify where tokens go; try again')
    }
  }
  if (res.signers.feePayer !== ctx.owner) violations.push('server named a different fee payer')
  for (const s of res.signers.extra)
    if (!ctx.extraSigners.includes(s)) violations.push(`server asked for an unknown signer ${s}`)
  if (res.transactions.length === 0 || res.transactions.length > 4) violations.push('unexpected number of transactions')
  for (const [i, b64] of res.transactions.entries()) {
    let bytes: Uint8Array
    let parsed: ParsedTransaction
    try {
      bytes = base64ToBytesSafe(b64)
      parsed = parseTransaction(bytes)
    } catch (e) {
      violations.push(`transaction ${i + 1} cannot be decoded`)
      continue
    }
    const result = checkTransaction(parsed, policy)
    violations.push(...result.violations.map((v) => `tx ${i + 1}: ${v}`))
    txs.push({ parsed, result, bytes })
  }
  // Swap-only transactions may skip the position; the bundle as a whole may not.
  if (txs.length > 0 && !txs.some((t) => t.result.referencesPosition))
    violations.push('no transaction references the chosen position')
  const feeCapRaw: Record<string, bigint> = {}
  for (const d of Object.values(policy.feeDestinations ?? {})) feeCapRaw[d.mint] = d.maxRaw
  return { ok: violations.length === 0, txs, violations, feeCapRaw }
}

/** Pool vaults (read on-chain), oracle and position token accounts, and owners of the remaining writable accounts. */
async function addAccountFacts(policy: TxPolicy, res: TxResponse, ctx: CheckContext): Promise<void> {
  const read = ctx.readAccounts!
  const [poolAcc] = await read([ctx.pool])
  if (!poolAcc || poolAcc.owner !== PROGRAMS.whirlpool) throw new Error('pool is not a Whirlpool')
  const w = decodeWhirlpool(poolAcc.data, ctx.pool)
  await setFeeCaps(policy, ctx, w, read)
  const known = [w.tokenVaultA, w.tokenVaultB, await oraclePda(ctx.pool)]
  for (const m of ctx.positionMints) known.push(await findAta(ctx.owner, m, PROGRAMS.token2022))
  policy.knownAccounts = known
  const trusted = new Set([
    ...known,
    ...(policy.ownDestinations ?? []),
    ...(policy.expectedPositionRefs ?? []),
    ctx.owner,
    ctx.pool,
    ...ctx.extraSigners,
  ])
  const unknown = new Set<string>()
  for (const b64 of res.transactions) {
    const tx = parseTransaction(base64ToBytesSafe(b64))
    const writable = new Set(tx.writable)
    for (const ix of tx.instructions)
      if (ix.programId === PROGRAMS.whirlpool)
        for (const a of ix.accounts) if (writable.has(a) && !trusted.has(a)) unknown.add(a)
  }
  const list = [...unknown]
  const accs = list.length ? await read(list) : []
  const owners: Record<string, string | null> = {}
  list.forEach((a, i) => (owners[a] = accs[i]?.owner ?? null))
  policy.accountOwners = owners
}

/** Uncollected fees of the existing positions in this action, read and computed on the phone. */
export async function positionFeesFromChain(
  ctx: Pick<CheckContext, 'pool' | 'positionMints'>,
  w: WhirlpoolAccount,
  read: ReadAccounts,
): Promise<{ a: bigint; b: bigint }> {
  let a = 0n
  let b = 0n
  const pdas = await Promise.all(ctx.positionMints.map((m) => positionPda(m)))
  const accs = await read(pdas)
  for (const [i, acc] of accs.entries()) {
    if (!acc) continue // the new position of an open/rebalance does not exist yet
    if (acc.owner !== PROGRAMS.whirlpool) throw new Error('position is not a Whirlpool position')
    const p = decodePosition(acc.data, pdas[i]!)
    if (p.whirlpool !== ctx.pool) throw new Error('position belongs to another pool')
    const starts = [tickArrayStartIndex(p.tickLowerIndex, w.tickSpacing), tickArrayStartIndex(p.tickUpperIndex, w.tickSpacing)]
    const addrs = await Promise.all(starts.map((s) => tickArrayPda(ctx.pool, s)))
    const [lo, up] = await read(addrs)
    if (!lo || !up || lo.owner !== PROGRAMS.whirlpool || up.owner !== PROGRAMS.whirlpool) throw new Error('tick arrays missing')
    const lower = tickInArray(decodeTickArray(lo.data), p.tickLowerIndex, w.tickSpacing)
    const upper = tickInArray(decodeTickArray(up.data), p.tickUpperIndex, w.tickSpacing)
    const q = collectFeesQuote({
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
    })
    a += q.feeOwedA
    b += q.feeOwedB
  }
  return { a, b }
}

async function setFeeCaps(policy: TxPolicy, ctx: CheckContext, w: WhirlpoolAccount, read: ReadAccounts) {
  const dests = Object.values(policy.feeDestinations ?? {})
  if (dests.length === 0) return
  const bps = BigInt(ctx.feeBpsMax ?? AppConfig.feeBpsMax)
  const fees = await positionFeesFromChain(ctx, w, read)
  const cap = (raw: bigint) => (raw * bps * (100n + FEE_CAP_MARGIN_PCT)) / (10_000n * 100n)
  for (const d of dests) d.maxRaw = d.mint === w.tokenMintA ? cap(fees.a) : d.mint === w.tokenMintB ? cap(fees.b) : 0n
}
