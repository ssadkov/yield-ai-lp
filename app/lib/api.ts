import { currentSelection } from './opportunities'
import { AppConfig } from '@/constants/app-config'
import type {
  FeaturedResponse,
  ApiError,
  FinderResponse,
  PlanResponse,
  PoolOverview,
  PositionsResponse,
  TxResponse,
} from './types'

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: ApiError,
  ) {
    super(body.error || `Request failed (${status})`)
  }
}

type FetchFn = typeof fetch

/** Client for this repo's server. The app never talks to CoinGecko or holds a key (SPEC §4). */
export function createApi(base: string = AppConfig.apiBase, fetchFn: FetchFn = (...a) => fetch(...a)) {
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response
    try {
      res = await fetchFn(`${base}${path}`, {
        ...init,
        headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) },
      })
    } catch {
      throw new ApiRequestError(0, { error: 'Cannot reach the Yield AI LP server. Check your connection.' })
    }
    const text = await res.text()
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      throw new ApiRequestError(res.status, { error: `Unexpected server response (${res.status})` })
    }
    if (!res.ok) throw new ApiRequestError(res.status, json as ApiError)
    return json as T
  }
  const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) })
  return {
    findPools: (token?: string, sort: 'volume' | 'tvl' | 'feeApr' = 'volume') =>
      call<FinderResponse>(`/api/v1/pools?${new URLSearchParams({ ...(token ? { token } : {}), sort }).toString()}`),
    trending: () => call<FinderResponse>('/api/v1/pools/trending'),
    featured: async () =>
      currentSelection(await call<FeaturedResponse>('/api/v1/pools/featured'), () =>
        call<FinderResponse>('/api/v1/pools?token=GLDx&sort=volume'),
      ),
    pool: (address: string) => call<PoolOverview>(`/api/v1/pools/${address}`),
    volatility: (address: string, interval = 'hour', window = '30d') =>
      call<{ volatility: { sigmaDaily: number } } & Record<string, unknown>>(
        `/api/v1/pools/${address}/volatility?interval=${interval}&window=${window}`,
      ),
    candles: (address: string) =>
      call<
        { candles: { t: number; o: number; h: number; l: number; c: number; v: number }[] } & Record<string, unknown>
      >(`/api/v1/pools/${address}/candles?interval=hour&window=7d`),
    plan: (body: {
      pool: string
      amountUsd?: number
      amountA?: number
      amountB?: number
      widthPct?: number
      targetDays?: number
    }) => post<PlanResponse>('/api/v1/plan', body),
    tokenSafety: (mint: string) =>
      call<{ safety: import('./types').TokenSafety } & import('./types').Meta>(`/api/v1/tokens/${mint}/safety`),
    positions: (owner: string) => call<PositionsResponse>(`/api/v1/positions?owner=${owner}`),
    txOpen: (body: Record<string, unknown>) => post<TxResponse>('/api/v1/tx/open', body),
    txClaim: (body: { owner: string; positionMint: string }) => post<TxResponse>('/api/v1/tx/claim', body),
    txClose: (body: { owner: string; positionMint: string; slippageBps?: number }) =>
      post<TxResponse>('/api/v1/tx/close', body),
    txRebalance: (body: Record<string, unknown>) => post<TxResponse>('/api/v1/tx/rebalance', body),
    insight: (owner: string, positionMint: string) =>
      call<
        {
          moved: { text: string | null; largeTrades: { time: string; kind: string; volumeUsd: number }[] }
          health: null | {
            hours: number
            inRangeHours: number
            inRangeShare: number
            feesEst24hUsd: number
            projection24hUsd: number
            method: string
          }
        } & import('./types').Meta
      >(`/api/v1/positions/${positionMint}/insight?owner=${owner}`),
    seeker: (owner: string) =>
      call<
        {
          genesisToken: { holds: boolean; mint: string | null; memberNumber: string | null }
          skr: { mint: string; priceUsd: number | null }
        } & import('./types').Meta
      >(`/api/v1/seeker?owner=${owner}`),
    subscribe: (body: Record<string, unknown>) => post<{ ok: boolean }>('/api/v1/alerts/subscribe', body),
    unsubscribe: (body: { owner: string; expoPushToken: string }) =>
      post<{ ok: boolean; removed: boolean }>('/api/v1/alerts/unsubscribe', body),
  }
}

export type Api = ReturnType<typeof createApi>
export const api = createApi()
