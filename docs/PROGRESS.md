# Progress log

Newest at the bottom. Format: `## YYYY-MM-DD HH:MM UTC — task` then result, verification, open
issues, next.

## 2026-12-04 21:00 UTC — repo created (local session)

- Added SPEC, TASKS, CLAUDE.md, README, `.env.example`, fixtures (CoinGecko onchain pool, OHLCV
  day ×180 and hour ×720, trades ×40, search, simple price; Orca pool stats) captured
  2026-12-04 ~20:35 UTC, and `reference/yieldai-orca/` (ported, reviewed for secrets: only env var
  names, no values).
- The app template was **not** scaffolded locally. Next: M0.
- CoinGecko paths probed 2026-12-04 20:40 UTC on the keyless GeckoTerminal base: **200** for
  `networks/solana/tokens/{mint}/info`, `…/tokens/{mint}/pools`, `networks/solana/trending_pools`,
  `networks/solana/dexes/orca/pools`, `simple/networks/solana/token_price/{mints}`,
  `networks/solana/pools/{addr}/trades`, `networks/solana/pools/{addr}?include=base_token,quote_token`.
  **429 (not verified)**: `…/tokens/{mint}/top_holders`, `…/ohlcv/minute`. The keyless base
  rate-limits after ~5 quick calls — cache aggressively, space calls ≥ 2 s, use fixtures in tests.
- Snapshot numbers for sanity checks: cbBTC/USDC price ≈ $47.8k, TVL ≈ $2.93M, 24h volume
  ≈ $31.1M, fee rate 0.04 %, Orca 30d fees/TVL 5.92 %, daily σ ≈ 3.1 % (30 daily closes).

## 2026-12-05 22:12 UTC — M0 skeleton + M1 packages/core

- M0: npm workspaces (`server`, `packages/core`), strict TS, vitest; `app/` scaffolded with the
  official Solana Mobile CLI from the `expo-kit-minimal` template (first app commit is the pure
  template — see DECISIONS); app name/package/scheme set. Branch `night/2026-12-05`, draft PR #1.
- M1: `packages/core` — CoinGecko client (pro/demo/keyless bases, header from plan, plan-gated
  megafilter/top_holders return `needs-plan` without a call, 429/5xx retry with backoff,
  timeouts, key never in URLs/sources), typed parsers for pool, pool lists, OHLCV, trades,
  token info, top holders, onchain token price, simple price, coin-by-contract; on-chain
  readers (Whirlpool, position, SPL/Token-2022 mint with extensions) with a tiny JSON-RPC
  reader; optional Orca API cross-check; pool guard + token safety; peg map + defaults in
  `src/config.ts`; math (volatility, width↔days, tick snapping via whirlpools-core, liquidity
  via `increaseLiquidityQuote*`, fee estimate, IL scenarios, edge proximity, backtest).
- New fixtures captured live 2026-12-04 ~22:04 UTC (keyless GeckoTerminal + mainnet RPC): token
  info, token pools, trending, Orca DEX pools, token prices, pool with includes, Whirlpool
  accounts (cbBTC/USDC, SOL/USDC), mints (cbBTC, USDC, PYUSD Token-2022).
- Verified: `npx tsc -p packages/core` clean; 47 vitest tests pass (σ_daily of the last 30 daily
  candles within 2.8–3.4 %, SPEC width↔days examples, decoder fields equal Orca API fixture).
- Open: keyless OHLCV with `currency=token` hit 429 during capture — tests use the USD-priced
  fixture (identical for a USDC-quoted pool). No CoinGecko key in this environment.
- Next: M2 server.
