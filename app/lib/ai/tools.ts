/**
 * Assistant tools (SPEC §9). They run in the app and call this repo's server, so answers are
 * grounded in CoinGecko + chain data. Every result carries `sources`; the model must cite them.
 * Pattern follows github.com/ssadkov/yield-ai-agent `src/lib/advisor/tools.ts` (MIT): the model
 * proposes, it never builds or signs; `propose_action` only shows a card that opens Review & sign.
 */
import type { Api } from '../api'
import type { Source } from '../types'

export type ProposedAction = {
  action: 'open' | 'rebalance' | 'claim' | 'close'
  pool?: string
  positionMint?: string
  widthPct?: number
  targetDays?: number
  amountUsd?: number
  reason: string
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const addr = { type: 'string', description: 'Solana address (base58)' }

export const TOOL_DEFS = [
  {
    type: 'function' as const,
    function: {
      name: 'get_pool',
      description:
        'Orca Whirlpool pool overview: on-chain price, fee tier, CoinGecko TVL, 24h volume, pool fee APR, price change, pool guard and token safety.',
      parameters: obj({ pool: addr }, ['pool']),
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'find_pools',
      description:
        'Use token "featured" for the four pools on Home, or a token symbol or mint for other Orca pools (CoinGecko), with TVL, volume, fee APR and guard verdict.',
      parameters: obj({ token: { type: 'string' }, sort: { type: 'string', enum: ['volume', 'tvl', 'feeApr'] } }, [
        'token',
      ]),
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'token_safety',
      description:
        'Token safety check before LPing a long-tail token: authorities, Token-2022 extensions, holders, trust score.',
      parameters: obj({ mint: addr }, ['mint']),
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'plan_range',
      description:
        'Plan a range for a pool from CoinGecko volatility: give amountUsd and either targetDays (how long it should stay in range) or widthPct (±%). Returns range, fee estimate, expected days in range, backtest and price scenarios vs holding.',
      parameters: obj(
        { pool: addr, amountUsd: { type: 'number' }, targetDays: { type: 'number' }, widthPct: { type: 'number' } },
        ['pool', 'amountUsd'],
      ),
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'get_my_positions',
      description: "The user's Orca positions: range, status, distance to edges, value, unclaimed fees.",
      parameters: obj({}),
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'explain_alert',
      description:
        'Facts to explain an alert about one position: its status and edges now, plus the pool price change (1h/24h) from CoinGecko.',
      parameters: obj({ positionMint: addr }, ['positionMint']),
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'explain_transaction',
      description:
        'Read a Solana transaction by signature: programs used, network fee, success, and token balance changes of the user.',
      parameters: obj({ signature: { type: 'string' } }, ['signature']),
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'propose_action',
      description:
        'Show the user an action card (open, rebalance, claim or close) that opens the normal Review & sign screen. Never say the action happened; the user reviews and signs it.',
      parameters: obj(
        {
          action: { type: 'string', enum: ['open', 'rebalance', 'claim', 'close'] },
          pool: addr,
          positionMint: addr,
          widthPct: { type: 'number' },
          targetDays: { type: 'number' },
          amountUsd: { type: 'number' },
          reason: { type: 'string' },
        },
        ['action', 'reason'],
      ),
    },
  },
]

export const SYSTEM_PROMPT = `You are the Yield AI LP assistant inside an Android app for Orca Whirlpool concentrated-liquidity positions on Solana.
Rules:
- Use tools for every number. Never invent prices, APRs, volumes, fees or balances. Cite the sources a tool returned (CoinGecko, on-chain, Orca API) in plain words, e.g. "(CoinGecko, on-chain)".
- Fee APR is not profit. When you talk about fees, also say what happens if price leaves the range: below the range the position is 100 % the first token, above it 100 % the second token, and it earns no fees.
- Estimates (fees, days in range, backtest) are estimates; say so.
- You cannot build, sign or send transactions. To suggest an action, call propose_action; the user reviews and signs it in their wallet.
- Lead with the dollar outcome. Use short plain-text paragraphs without markdown tables or headings. For comparisons call find_pools with token "featured" first. For one pool use get_pool and plan_range before quoting its range income. Whole pool daily fees for a sample deposit are deposit × feeAprPct / 36500. Name the 24h window and distinguish this from range fees.
- Explain the downside with a concrete price scenario when available, then give one next step. USDC-only entry swaps part into the other asset and requires SOL for network costs. Mention issuer risk for xStocks.
- Current value already includes unclaimed fees. Never add them twice. openingDeposit is the initial on-chain liquidity in token units. usdAtPlan uses local plan prices and is approximate. Missing deposit or claim history means total profit is unknown.
- Be concise. Answer in the user's language.`

export interface ToolContext {
  api: Api
  owner?: string
  openingFor?: (p: import('../types').PositionView) => Promise<import('../opening').Opening | null>
  getTransaction?: (signature: string) => Promise<unknown>
}

function result(data: unknown, sources: Source[] | undefined): string {
  return JSON.stringify({ ok: true, data, sources: (sources ?? []).map((s) => ({ kind: s.kind, label: s.label })) })
}
function failure(message: string): string {
  return JSON.stringify({ ok: false, error: message })
}

function validAction(a: Partial<ProposedAction>): ProposedAction | null {
  if (!a.action || !['open', 'rebalance', 'claim', 'close'].includes(a.action)) return null
  if (a.action === 'open' && !a.pool) return null
  if (a.action !== 'open' && !a.positionMint) return null
  if (a.amountUsd !== undefined && !(a.amountUsd > 0 && a.amountUsd < 1e9)) return null
  if (a.widthPct !== undefined && !(a.widthPct > 0 && a.widthPct <= 500)) return null
  return { ...a, reason: String(a.reason ?? '').slice(0, 300) } as ProposedAction
}

export async function runTool(
  name: string,
  argsJson: string,
  ctx: ToolContext,
): Promise<{ content: string; action?: ProposedAction }> {
  let args: Record<string, any>
  try {
    args = JSON.parse(argsJson || '{}')
  } catch {
    return { content: failure('arguments must be JSON') }
  }
  try {
    switch (name) {
      case 'get_pool': {
        const r = await ctx.api.pool(String(args.pool))
        return {
          content: result(
            {
              pool: r.pool,
              market: r.market,
              guard: r.guard.verdict,
              guardNotes: [...r.guard.checks, ...(r.guard.tokens ?? []).flatMap((t) => t.checks)]
                .filter((c) => c.level !== 'pass')
                .map((c) => c.text),
            },
            r.sources,
          ),
        }
      }
      case 'find_pools': {
        if (String(args.token).trim().toLowerCase() === 'featured') {
          const feed = await ctx.api.featured()
          return {
            content: result(
              feed.pools.map((p) => ({
                pool: p.address,
                pair: p.name,
                feeAprPct: p.feeAprPct,
                volume24hUsd: p.volume24hUsd,
                tvlUsd: p.tvlUsd,
                guard: p.guard,
              })),
              feed.sources,
            ),
          }
        }
        const r = await ctx.api.findPools(String(args.token), args.sort)
        return { content: result(r.pools.slice(0, 8), r.sources) }
      }
      case 'token_safety': {
        const r = await ctx.api.tokenSafety(String(args.mint))
        return {
          content: result(
            { verdict: r.safety.verdict, checks: r.safety.checks.map((c) => `${c.level}: ${c.text}`) },
            r.sources,
          ),
        }
      }
      case 'plan_range': {
        const r = await ctx.api.plan({
          pool: String(args.pool),
          amountUsd: Number(args.amountUsd),
          ...(args.widthPct ? { widthPct: Number(args.widthPct) } : { targetDays: Number(args.targetDays ?? 7) }),
        })
        const p = r.plan
        return {
          content: result(
            {
              range: p.range,
              expectedDaysInRange: p.expectedDaysInRange.days,
              feesPerDayUsd: p.fees.feesPerDayUsd,
              feeAprPct: p.fees.feeAprPct,
              volatilityDaily: p.volatility.sigmaDaily,
              backtest: p.backtest && { static: p.backtest.static, recentre: p.backtest.recentre },
              scenarios: p.scenarios.scenarios.map((s) => ({
                label: s.label,
                positionUsd: s.positionUsd,
                holdUsd: s.holdUsd,
                composition: s.composition,
              })),
              risk: p.risk,
            },
            r.sources,
          ),
        }
      }
      case 'get_my_positions': {
        if (!ctx.owner) return { content: failure('no wallet connected') }
        const r = await ctx.api.positions(ctx.owner)
        return {
          content: result(
            await Promise.all(
              r.positions.map(async (p, i) => ({
                openingDeposit: i < 3 && ctx.openingFor ? await ctx.openingFor(p).catch(() => null) : null,
                positionMint: p.positionMint,
                pool: p.pool,
                label: p.label,
                status: p.status,
                price: p.price,
                lowerPrice: p.lowerPrice,
                upperPrice: p.upperPrice,
                toLowerPct: p.edge.toLowerPct,
                toUpperPct: p.edge.toUpperPct,
                valueUsd: p.valueUsd,
                unclaimedFeesUsd: p.fees.valueUsd,
              })),
            ),
            r.sources,
          ),
        }
      }
      case 'explain_alert': {
        if (!ctx.owner) return { content: failure('no wallet connected') }
        const r = await ctx.api.positions(ctx.owner)
        const p = r.positions.find((x) => x.positionMint === args.positionMint)
        if (!p) return { content: failure('position not in this wallet') }
        const [pool, insight, opening] = await Promise.all([
          ctx.api.pool(p.pool),
          ctx.api.insight?.(ctx.owner, p.positionMint).catch(() => null),
          ctx.openingFor?.(p).catch(() => null),
        ])
        return {
          content: result(
            {
              position: {
                label: p.label,
                status: p.status,
                price: p.price,
                lowerPrice: p.lowerPrice,
                upperPrice: p.upperPrice,
                edge: p.edge,
                riskLine: p.riskLine,
                openingDeposit: opening ?? null,
                currentValueIncludingFeesUsd: p.valueUsd,
                unclaimedFeesUsd: p.fees.valueUsd,
                modeledRangeHealth: insight?.health ?? null,
              },
              priceChangePct: pool.market?.priceChangePct ?? null,
              volume24hUsd: pool.market?.volume24hUsd ?? null,
            },
            [...r.sources, ...pool.sources, ...(insight?.sources ?? [])],
          ),
        }
      }
      case 'explain_transaction': {
        if (!ctx.getTransaction) return { content: failure('transaction lookup unavailable') }
        const tx = await ctx.getTransaction(String(args.signature))
        return { content: result(summariseTx(tx, ctx.owner), [{ kind: 'onchain', label: 'Solana transaction' }]) }
      }
      case 'propose_action': {
        const a = validAction(args)
        if (!a) return { content: failure('invalid action: open needs pool; others need positionMint') }
        return {
          content: JSON.stringify({
            ok: true,
            shown: true,
            note: 'Card shown. The user reviews and signs it; nothing has happened yet.',
          }),
          action: a,
        }
      }
      default:
        return { content: failure(`unknown tool ${name}`) }
    }
  } catch (e) {
    return { content: failure(e instanceof Error ? e.message : 'tool failed') }
  }
}

/** Compact, model-friendly summary of a jsonParsed transaction. */
export function summariseTx(tx: any, owner?: string) {
  if (!tx) return { found: false }
  const msg = tx.transaction?.message
  const programs = Array.from(new Set((msg?.instructions ?? []).map((i: any) => i.programId ?? i.program))).slice(0, 12)
  const pre = tx.meta?.preTokenBalances ?? []
  const post = tx.meta?.postTokenBalances ?? []
  const changes: Record<string, number> = {}
  for (const b of post)
    if (!owner || b.owner === owner) changes[b.mint] = (changes[b.mint] ?? 0) + Number(b.uiTokenAmount?.uiAmount ?? 0)
  for (const b of pre)
    if (!owner || b.owner === owner) changes[b.mint] = (changes[b.mint] ?? 0) - Number(b.uiTokenAmount?.uiAmount ?? 0)
  const memo = (tx.meta?.logMessages ?? []).find((l: string) => l.includes('Memo')) ?? null
  return {
    found: true,
    success: !tx.meta?.err,
    feeSol: (tx.meta?.fee ?? 0) / 1e9,
    programs,
    tokenChangesForUser: changes,
    memo,
    yieldAiFee: (tx.meta?.logMessages ?? []).some((l: string) => l.includes('yield-ai-lp:fee:v1')),
  }
}
