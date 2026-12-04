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
  **Rate: 10 % (`FEE_BPS=1000`), set by the owner 2026-12-05.** The fee is active only when both
  `FEE_BPS > 0` and `FEE_RECIPIENT` are set; the recipient address is not chosen yet.
- 2026-12-05 (owner) — Add the AI assistant by reusing the Yield AI private advisor
  (github.com/ssadkov/yield-ai-agent).
- 2026-12-05 — **App scaffold via local template path.** `npx solana-mobile@0.6.0 create` runs
  non-interactively (`create app --template <path> --skip-git --skip-install --pm npm`), but its
  GitHub tarball download returned 403 in the cloud sandbox. The official
  `github.com/solana-mobile/templates` repo was git-cloned (commit `44efac78`) and
  `mobile/expo-kit-minimal` passed as a local template path; the CLI's init step ran normally.
  First app commit = that output unmodified (+ the template's own `.gitignore`, which the CLI
  dropped). Revert: re-run the CLI with `--template expo-kit-minimal` on a machine with GitHub API
  access and diff.
- 2026-12-05 — **Vitest 3.2 at the root, not 4.x.** npm 10.9 crashes (`edgesOut` of null) resolving
  vitest 4 peers in this workspace. The app keeps its own template toolchain. Revert: bump when
  npm is fixed.
- 2026-12-05 — **CoinGecko endpoints verified against docs.coingecko.com** (research pass, pages in
  the session scratchpad). Corrections to SPEC §4.1: mint → coin id lookup is
  `/coins/solana/contract/{mint}` (asset platform id, not coin id); GeckoTerminal token info
  already returns `coingecko_coin_id`, so the contract lookup is only a fallback. Confirmed
  Analyst-only: `pools/megafilter` and `tokens/{mint}/top_holders` (keyless top_holders returned
  401 on 2026-12-05 22:04 UTC). Limits: `token_price` 30 mints/call (Demo) vs 100 (Analyst);
  `pools/multi` 30 vs 50; OHLCV `limit` ≤ 1000, `aggregate` hour 1/4/12, minute 1/5/15;
  `currency=token` gives prices in the other pool token. Keyless `simple/price` uses
  `https://api.coingecko.com/api/v3` without a key. Attribution wording per the CoinGecko brand
  guide: "Data by CoinGecko" linking to coingecko.com/en/api, shown next to the data.
- 2026-12-05 — **Token-2022 extensions in the pool guard.** A transfer-fee extension with a
  non-zero fee or a transfer hook with a program set = blocked (SPEC §4.3). The extension present
  but inactive (0 % fee, no hook program — e.g. PYUSD) = warning ("the issuer can turn it on"),
  because blocking every such stablecoin would block major pools. Revert: treat presence as block
  in `packages/core/src/guard.ts`.
- 2026-12-05 — **Freeze/mint authority comes from the on-chain mint when available**, CoinGecko
  token info otherwise. Both are shown with their source. Issuer-backed tokens in the peg map get
  an explanation ("normal for regulated stablecoins") but still a warning.
- 2026-12-05 — **Backtest = two strategies.** "Static" opens today's width at the first candle and
  never moves; "re-centre" re-opens the same width at the close of each hour that ends outside
  the range (swap costs ignored, stated in assumptions). Today's liquidity share is used for all
  hours. SPEC §5 asked for in-range share, fees, end value vs hold and rebalance count — both
  strategies report all four.
