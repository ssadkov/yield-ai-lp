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

- [ ] CoinGecko client: base URL + key + header name from config; supports Pro, Demo and the
      no-key GeckoTerminal base; typed parsers for pool, OHLCV, trades, simple price; timeouts;
      small retry on 429 with backoff; never logs the key.
- [ ] Orca API client: pool by address with stats 24h/7d/30d; parser tolerant to nulls.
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
- [ ] `POST /api/v1/plan` (validate input with zod; reject unknown pools in MVP — allowlist the
      cbBTC/USDC pool, keep the list in one config file).
- [ ] `GET /api/v1/positions?owner=` ported from `reference/yieldai-orca/userPositions.route.ts`
      (replace the Jupiter price call with CoinGecko where it is a token we know; keep Jupiter
      as fallback only if it needs no key). Add status, edge proximity, distance to each edge in %.
- [ ] Route tests with mocked fetch/RPC using fixtures.

## M3 — `server/` transaction builders

- [ ] Shared builder: Solana RPC from env (`SOLANA_RPC_URL`), address-only signer, kit→web3
      instruction conversion (from `reference/yieldai-orca/whirlpoolActions.ts`), compute budget,
      blockhash, base64 serialisation, `expiresAt`.
- [ ] `POST /api/v1/tx/claim`, `/tx/close` (port, with ownership checks).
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
- [ ] Pool screen with price chart (hourly candles) and the range band; "Data by CoinGecko".
- [ ] Plan screen: width slider and "days in range" mode, backtest, IL scenarios, risk lines.
- [ ] Review & sign: show summary, verify tx (SPEC §7), sign via MWA, send, track confirmation,
      journal before send.
- [ ] Positions list + Position detail with claim / close / rebalance.
- [ ] Typecheck and, if possible here, `npx expo export --platform android` as a bundling check.

## M5 — Alerts

- [ ] Storage interface + memory/JSON adapter + Upstash Redis REST adapter (env-gated).
- [ ] Subscribe/unsubscribe endpoints; app registers an Expo push token (`expo-notifications`)
      and lets the user set thresholds.
- [ ] Cron endpoint: evaluate near-edge, out-of-range, back-in-range, cbBTC/BTC peg deviation
      (> 0.5 % default), fee APR drop (24h < 50 % of 7d); cooldown/dedup per (position, type);
      send via Expo Push API; tests with fixtures.
- [ ] `vercel.json` cron (every 5 min) — config only, do not deploy.
- [ ] Notification tap → deep link → Position detail with the rebalance sheet open.

## M6 — Submission docs

- [ ] README: what it is, how CoinGecko API is used (endpoint by endpoint, with file links),
      how Solana Mobile is used (MWA, Seed Vault via MWA, template provenance), setup for server
      and app, `.env.example`, what was built from 1 Dec (everything in this repo except
      `reference/`, which is ported pre-1-Dec code — say so), screenshots placeholder list.
- [ ] `docs/DEMO.md`: a 3-minute demo script (plan → open → alert → rebalance).

## Stretch (continue here when the above is done — do not stop early)

- [ ] Pool picker beyond cbBTC/USDC: SOL/USDC, cbBTC/SOL — discovered via CoinGecko search,
      filtered by TVL/volume, still allowlisted in config.
- [ ] "Why did it move?" line on the position screen: CoinGecko price change 1h/24h for BTC vs
      the pool, recent large trades on the pool.
- [ ] Hourly "range health" card: % of last 24 h in range, fees earned estimate vs projection.
- [ ] Seeker extras: detect Seeker Genesis Token holding and show a badge; SKR price card.
- [ ] dApp Store readiness checklist (`docs/DAPP_STORE.md`): icons, screenshots list, release
      signing notes, privacy text.
- [ ] Hardening: input fuzzing on `/plan`, RPC failure paths, stale-price guards, rate-limit
      handling, error UX copy.
- [ ] Accessibility and empty/loading/error states on every screen.
