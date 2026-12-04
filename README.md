# Yield AI LP

A Seeker app for any Orca Whirlpool liquidity position (demo: cbBTC/USDC): plan a range from real volatility, open it
from your phone's wallet, get a push before price leaves the range, and rebalance in one tap.
Market data by [CoinGecko API](https://www.coingecko.com/en/api). Non-custodial: positions stay in
your wallet, the server only builds unsigned transactions.

Built for the Long Tail hackathon (CoinGecko API × Superteam), Seeker Mobile Apps track.

**Status: in development (started 2026-12-05).** See [docs/SPEC.md](docs/SPEC.md),
[docs/TASKS.md](docs/TASKS.md) and [docs/PROGRESS.md](docs/PROGRESS.md).

## Layout

- `app/` — Android app (Expo, from the official Solana Mobile template), Mobile Wallet Adapter.
- `server/` — API: CoinGecko and Orca data, range planning, unsigned transactions, alerts.
- `packages/core/` — data clients and math shared by the server.
- `fixtures/` — real API responses captured 2026-12-05, used by tests.
- `reference/yieldai-orca/` — Orca code ported from Yield AI's web app (written before 2026-12-01),
  kept unchanged for provenance. Everything else in this repo is new work from 2026-12-05.

## Risk

Concentrated liquidity is not a savings product. If the price falls below your range, the position
is entirely cbBTC; above it, entirely USDC. Fee estimates are estimates. Nothing here is financial
advice.
