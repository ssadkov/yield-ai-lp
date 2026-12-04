# Tasks

Work top to bottom. Each task ends with a commit + push and a line in `docs/PROGRESS.md`.
Mark `[x]` when done and verified; `[~]` when done but not verifiable here (say why in PROGRESS).

## M0 — Repo skeleton (timebox 45 min)

- [ ] Root `package.json` with npm workspaces `server`, `packages/core`; root scripts
      `typecheck`, `test`, `lint` that run across workspaces. TypeScript strict. Vitest.
- [ ] Scaffold `app/` from the official template: `npx solana-mobile@latest create` → Expo Kit
      Minimal (Expo, React Native, Solana Kit). If the CLI is interactive, find its
      non-interactive flags (`--help`) or answer prompts via stdin; if the CLI cannot run here,
      clone `https://github.com/solana-mobile/templates` and copy the Expo Kit Minimal template,
      and record exactly what was done in `docs/DECISIONS.md` (the hackathon requires starting from
      an official template — keep the provenance obvious in git history: first app commit = pure
      template, no edits).
- [ ] Set app name "Yield AI LP", Android package `com.yieldai.lp`, scheme `yieldailp`.

## M1 — `packages/core` (highest value: this is where CoinGecko data does the work)

Read SPEC §4 first: CoinGecko is the primary data layer, the Orca API is optional, nothing may
assume BTC or a particular pool (cbBTC/USDC is only the default/demo).

- [ ] Verify the CoinGecko endpoints in SPEC §4.1 against https://docs.coingecko.com (paths,
      params, which need the Analyst plan); correct the table + DECISIONS entry if needed.
- [ ] CoinGecko client: base URL + key + header name from config; supports Pro, Demo and the
      no-key GeckoTerminal base; typed parsers for every endpoint in SPEC §4.1 (pools, search,
      token pools, trending, token info, top holders, OHLCV, trades, onchain token price,
      simple price); plan-gated endpoints return a typed "needs Analyst plan" result; timeouts;
      small retry on 429 with backoff; never logs the key.
- [ ] On-chain Whirlpool reader (fee rate, tick spacing, sqrtPrice, tick, active liquidity, mints)
      — port the decoder from `reference/yieldai-orca/userPositions.route.ts`.
- [ ] Orca API client (optional, behind `ORCA_API_ENABLED`): pool stats as a cross-check only.
- [ ] Pool guard (SPEC §4.3) and mint → CoinGecko coin id peg map (config file; cbBTC→bitcoin,
      USDC/USDT→$1, more later).
- [ ] Math: volatility (log returns, σ per candle, daily, annual); width↔target-days;
      range snapping to ticks (via `@orca-so/whirlpools-core`); fee/day estimate from active
      liquidity; IL scenarios; edge proximity; backtest over hourly candles. Every function
      returns its assumptions alongside the numbers.
- [ ] Unit tests against `fixtures/` (the 2026-12-05 snapshot: daily σ ≈ 3.1 % on 30 daily
      candles — assert within a tolerance), plus synthetic series with known answers.

## M2 — `server/` read endpoints

- [ ] Next.js App Router project, `/api/v1/health`.
- [ ] `GET /api/v1/pools/{address}` and `/volatility` with in-memory caching (pool 60 s,
      OHLCV 10 min), `sources[]`, `asOf`, attribution.
- [ ] `GET /api/v1/pools?token=…`, `/api/v1/pools/trending`, `/api/v1/tokens/{mint}/safety`
      (pool finder + token safety, SPEC §4.1 #1–2).
- [ ] `POST /api/v1/plan` for any pool that passes the pool guard (validate input with zod).
- [ ] `GET /api/v1/positions?owner=` ported from `reference/yieldai-orca/userPositions.route.ts`;
      USD prices from CoinGecko onchain token price (drop Jupiter). Add status, edge proximity,
      distance to each edge in %. All Orca positions of the wallet, any pool.
- [ ] Route tests with mocked fetch/RPC using fixtures.

## M3 — `server/` transaction builders

- [ ] Shared builder: Solana RPC from env (`SOLANA_RPC_URL`), address-only signer, kit→web3
      instruction conversion (from `reference/yieldai-orca/whirlpoolActions.ts`), compute budget,
      blockhash, base64 serialisation, `expiresAt`.
- [ ] `POST /api/v1/tx/claim`, `/tx/close` (port, with ownership checks), including the Yield AI
      fee on collected trading fees (SPEC §8: transferChecked to the recipient's existing ATA,
      Memo `yield-ai-lp:fee:v1`, skip when ATA missing or share < $0.01, `FEE_BPS=0` → no fee
      instructions at all). Tests for each branch.
- [ ] `POST /api/v1/tx/open`: both-token deposit with price bounds from the plan and slippage;
      USDC-only deposit = Orca swap of the right share to cbBTC (SDK `swapInstructions`) then open —
      one tx if it fits 1232 bytes, else two ordered txs.
- [ ] `POST /api/v1/tx/rebalance`: close → swap to the new ratio → open, ordered txs with a
      summary of expected amounts and costs.
- [ ] Tests: build against fixtures / mocked RPC; assert signer = owner, fee payer = owner,
      only allowlisted programs, size limits. No mainnet sends from this environment.

## M4 — `app/` screens and wallet flow

- [ ] API client to `server/` (base URL from `EXPO_PUBLIC_API_BASE`), typed with the core types.
- [ ] Connect via MWA (template's wiring), show address, disconnect.
- [ ] Pool finder screen (search any token, trending, cbBTC/USDC pinned as default).
- [ ] Pool screen with token safety, price chart (hourly candles) and the range band;
      "Data by CoinGecko".
- [ ] Plan screen: width slider and "days in range" mode, backtest, IL scenarios, risk lines.
- [ ] Review & sign: show summary, verify tx (SPEC §7), sign via MWA, send, track confirmation,
      journal before send.
- [ ] Positions list + Position detail with claim / close / rebalance.
- [ ] Typecheck and, if possible here, `npx expo export --platform android` as a bundling check.

## M5 — Alerts

- [ ] Storage interface + memory/JSON adapter + Upstash Redis REST adapter (env-gated).
- [ ] Subscribe/unsubscribe endpoints; app registers an Expo push token (`expo-notifications`)
      and lets the user set thresholds.
- [ ] Cron endpoint: evaluate near-edge, out-of-range, back-in-range, peg deviation for mapped
      tokens (> 0.5 % default), volatility spike, fee APR drop (CoinGecko volume h6 vs h24);
      cooldown/dedup per (position, type);
      send via Expo Push API; tests with fixtures.
- [ ] `vercel.json` cron (every 5 min) — config only, do not deploy.
- [ ] Notification tap → deep link → Position detail with the rebalance sheet open.

## M5b — AI assistant (SPEC §9; reuse github.com/ssadkov/yield-ai-agent)

- [ ] Read yield-ai-agent (README, `src/lib/advisor/`, `src/lib/credits/`) — WebFetch the raw
      files from GitHub; write `docs/AI_REUSE.md`: what is copied, what is adapted, what is new.
- [ ] Server: AI proxy route modelled on `nearProxy.ts` + `proxyPolicy.ts` (forwards, adds the
      key, enforces policy and allowance; never logs message bodies); provider via env; mocked
      provider in tests.
- [ ] Core/app: tool definitions and handlers (SPEC §9 list) calling this server's API; tool
      results carry `sources[]`.
- [ ] App: chat screen with starter questions, action cards that open Review & sign, privacy
      badge that is honest about the mode; E2EE port of `e2ee.ts` (mark `[~]` if it cannot be
      verified without a key).
- [ ] Credits: sign-in by `signMessage`, free daily allowance, credits from fees paid (memo
      `yield-ai-lp:fee:v1`), shown under the chat.

## M6 — Submission docs

- [ ] README: what it is, how CoinGecko API is used (endpoint by endpoint, with file links),
      how Solana Mobile is used (MWA, Seed Vault via MWA, template provenance), setup for server
      and app, `.env.example`, what was built from 1 Dec (everything in this repo except
      `reference/`, which is ported pre-1-Dec code — say so), screenshots placeholder list.
- [ ] `docs/DEMO.md`: a 3-minute demo script (plan → open → alert → rebalance).

## Stretch (continue here when the above is done — do not stop early)

- [ ] Extend the peg map (LSTs vs SOL, more stablecoins) and fixtures for SOL/USDC and a
      long-tail pair, with tests that the whole flow works for a non-BTC pool.
- [ ] "Why did it move?" line on the position screen: CoinGecko price change 1h/24h for BTC vs
      the pool, recent large trades on the pool.
- [ ] Hourly "range health" card: % of last 24 h in range, fees earned estimate vs projection.
- [ ] Seeker extras: detect Seeker Genesis Token holding and show a badge; SKR price card.
- [ ] dApp Store readiness checklist (`docs/DAPP_STORE.md`): icons, screenshots list, release
      signing notes, privacy text.
- [ ] Hardening: input fuzzing on `/plan`, RPC failure paths, stale-price guards, rate-limit
      handling, error UX copy.
- [ ] Accessibility and empty/loading/error states on every screen.
