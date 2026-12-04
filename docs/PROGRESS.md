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
