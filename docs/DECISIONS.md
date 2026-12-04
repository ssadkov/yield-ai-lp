# Decisions

One entry per decision: date, decision, why, how to revert. Owner decisions are marked (owner).

- 2026-12-05 (owner) — Separate app from the Yield AI savings app; Seeker Mobile Apps track;
  first pool cbBTC/USDC on Orca; positions in the user's wallet (not in the Yield AI Safe); manual
  rebalance from a push notification, no automation; server code lives in this public repo.
- 2026-12-05 (owner) — Any Orca Whirlpool pool is supported; cbBTC/USDC is only the default and
  the demo. CoinGecko is the primary data layer (market data, history, token data); current
  pool state comes from the chain; the Orca API is an optional cross-check.
- 2026-12-05 (owner) — Yield AI takes a share of the collected trading fees on claim / close /
  rebalance, in the same transaction (SPEC §8). The fee funds the AI assistant (SPEC §9).
  **Rate not set yet**: `FEE_BPS` defaults to 0 (no fee instructions) until the owner sets it.
- 2026-12-05 (owner) — Add the AI assistant by reusing the Yield AI private advisor
  (github.com/ssadkov/yield-ai-agent).
