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

## 2026-12-05 22:30 UTC — M2 positions + M3 transaction builders

- `GET /api/v1/positions?owner=` (ported from `reference/…/userPositions.route.ts`): all Orca
  positions of a wallet, any pool; live fees via `collectFeesQuote` on the boundary ticks; USD
  from CoinGecko onchain token price (Jupiter dropped); status, edge proximity, % to each edge,
  plain-language risk line.
- `POST /api/v1/tx/{claim,close,open,rebalance}` (ported from `whirlpoolActions.ts`, moved to
  kit v0 transactions): ownership check, Yield AI fee per SPEC §8 (floor(quoted × FEE_BPS/10 000)
  → recipient's existing ATA, memo `yield-ai-lp:fee:v1`, skip < $0.01 / no ATA / no price,
  nothing when FEE_BPS=0 or no recipient), single-token open with swap, rebalance close → swap →
  open. Position mint key comes from the device (DECISIONS).
- `packages/core/src/tx/inspect.ts`: dependency-free wire parser + SPEC §7 check (signers, fee
  payer, program allowlist, fee destinations and caps, approvals/authority changes rejected,
  size), used by tests now and by the app next.
- Verified: tsc clean; server 38 tests (+1 skipped recorder) and core 47 tests pass; `next build`
  OK; live smoke 22:26 UTC against keyless CoinGecko + public mainnet RPC: `/pools/{cbBTC/USDC}`
  and `/plan` ($1000, 7 days → σ_daily 3.8 %, range 43 463–53 064 USDC, est. $15/day) returned
  real data. Nothing signed or sent.
- Open: no live check of `/tx/*` against a wallet (needs a device). Balance check before open is
  not implemented (the wallet/simulation will reject an underfunded tx).
- Next: M4 app.

## 2026-12-05 22:40 UTC — M5 alerts (server)

- Storage interface + memory/JSON adapter + Upstash REST adapter; `POST /alerts/subscribe`,
  `/alerts/unsubscribe`; `GET /cron/check-alerts` (Bearer `CRON_SECRET`, constant-time compare,
  503 when unset); pure `evaluateAlerts` (near-edge, out/back-in-range, peg, vol spike, fee drop,
  cooldown, quiet hours); Expo Push API sender with deep links
  `yieldailp://position/{mint}?action=rebalance`; `server/vercel.json` cron (config only).
- Verified: tsc clean; server 50 tests pass (incl. cron over the recorded mainnet wallet with a
  mocked Expo endpoint). Not verified: real push delivery (needs a device token).
- Next: M4 app (deps installed in app/).

## 2026-12-05 22:50 UTC — M4 app

- Screens (Expo Router): Home (connect via the template's Seeker Connect/MWA, pool finder with
  search/top/trending/sort, cbBTC/USDC pinned), Pool (on-chain state + CoinGecko market, 7-day
  candle chart, pool guard + token safety, risk text), Plan (USD amount, "stay in range for N
  days" or "±width", range on the chart, σ, expected days, fees/APR with method and assumptions,
  IL scenarios, backtest, plain risk lines, deposit with token B / token A / both), Review & sign
  (server builds → phone runs the SPEC §7 check → device position key partial-signs → wallet
  `signTransactions` → journal → send in order → confirm), Positions (range bar, status, value,
  fees, distance to edge), Position detail (claim / close / rebalance sheet; deep link
  `?action=rebalance` opens it), Alerts (kinds, near-edge threshold, quiet hours, Expo push token),
  About (risks, fee, data sources), AI assistant placeholder.
- Verified: `npx tsc --noEmit` clean; app vitest 46 tests pass (13 new: phone-side tx check on
  server-built claim/open/rebalance fixtures incl. wrong recipient / lower share / missing device
  key; journal-before-send; wallet tampering rejected; unresolved entry blocks; deep links; API
  errors); `npx expo export --platform android` bundles (5.7 MB Hermes); the bundle contains no
  CoinGecko key header or Pro URL.
- [~] Not verifiable here: MWA connect/sign on a device or emulator, push token registration,
  notification tap, sending to mainnet. APK not built (needs EAS or Android SDK).
- Next: M5b AI assistant.

## 2026-12-05 23:05 UTC — M5b AI assistant

- See `docs/AI_REUSE.md` (copied / adapted / new, with origin files and commit). Server: sign-in
  challenge + session (Ed25519 over a SIWS-style text the app builds itself), `/ai/status`,
  `/ai/chat` proxy (policy, allowance, provider key, no body logging); fee credits counted from
  memo-tagged fee transfers. App: tools calling this server (results carry sources), agent loop,
  chat screen with starter questions, action cards → Plan / Position → Review & sign, allowance
  line, honest "standard mode · not end-to-end encrypted" badge; `e2ee.ts` ported (unused).
- Verified: server 62 tests (11 AI: real Ed25519 sign-in, forged tag, wrong signer, policy
  refusals, allowance 402, fee credits from a mocked memo tx), app 54 tests (E2EE round trip,
  HKDF parity with WebCrypto, agent loop, tool validation, sign-in client), tsc clean.
- [~] Unverified: real AI provider (no key), MWA signMessage on a device, E2EE (attestation not
  ported — UI says standard mode).
- Next: M6 docs.

## 2026-12-05 23:25 UTC — Stretch: Seeker extras, position insight, hardening

- Seeker Genesis Token badge (official group-membership check, re-implemented) + SKR price;
  position "why did it move?" (CoinGecko pool change, underlying coin 24 h change, large trades)
  and 24 h range health (hours in range, fee estimate vs projection); stale-price guard (on-chain
  vs CoinGecko gap > 2 % → warning in pool overview and plan risk lines); per-IP rate limit on
  /plan, /tx/*, /ai/chat; seeded /plan fuzz test (never 500).
- Verified: core 49, server 69, app tsc clean. [~] SGT detection not tried on a real SGT wallet.

## 2026-12-05 23:45 UTC — Session end: state, what is unverified, where to resume

**Pushing:** every commit pushed to `night/2026-12-05`; draft PR #1 updated.

**Works end to end here (typecheck + tests, fixtures and a recorded read-only mainnet RPC):**
- core 49 tests, server 72 tests (+2 skipped manual recorders), app 57 tests; root
  `npm run typecheck && npm test` green; `next build` OK (22 routes); `expo export --platform
  android` OK (bundle has no CoinGecko key header/URL).
- Live smoke (keyless CoinGecko + public mainnet RPC): `/pools/{cbBTC/USDC}` and `/plan` returned
  real data.
- Pool finder → pool (guard, safety, chart) → plan (σ, range, fees, days, backtest, IL, risk) →
  tx build (claim/close/open incl. single-token swap/rebalance, Yield AI fee per SPEC §8) →
  phone-side check (signers, programs, fee cap, **every writable Orca account verified against
  on-chain owners**) → journal → send; positions with insight; alerts cron + Expo push; AI
  assistant (sign-in, proxy, allowance, fee credits, tools); Seeker Genesis Token badge + SKR.

**Unverified [~] and why:** APK build (no Android SDK/EAS here); MWA connect / signTransactions /
signMessages on a device; push token + delivery + tap; any mainnet send (never signed or sent from
this session); real AI provider (no key; E2EE off and labelled); CoinGecko Analyst-only endpoints
live (no `COINGECKO_API_KEY` in this environment); SGT on a real holder wallet.

**Next 3 steps for the owner:**
1. Server env (Vercel or similar): `COINGECKO_PLAN=pro` + `COINGECKO_API_KEY` (Analyst),
   `FEE_RECIPIENT` (create its cbBTC/USDC ATAs, or the fee is skipped), `CRON_SECRET`,
   `SESSION_SECRET` (32+ chars), `AI_BASE_URL`/`AI_API_KEY`/`AI_MODEL`, optionally Upstash. Deploy
   `server/` (5-min cron needs Vercel Pro or an external scheduler).
2. Build the APK with EAS (`eas build -p android --profile production`) with
   `EXPO_PUBLIC_API_BASE`, `EXPO_PUBLIC_FEE_RECIPIENT` (same as server), `EXPO_PUBLIC_FEE_BPS_MAX=1000`,
   and the EAS project id for push; follow `docs/DAPP_STORE.md` for signing.
3. On a Seeker: connect, plan $10–20 on cbBTC/USDC, open, claim, rebalance from a push, ask the
   assistant — following `docs/DEMO.md`; record the demo; add screenshots to the README.

**Resume here (agent):** remaining polish — real app icons/splash, E2EE once attestation can be
verified in RN, a balance check before `/tx/open`, an app-side fuzz of the review flow.

## 2026-12-05 08:30 UTC — review fixes (local session)

- Review of PR #1 found three gaps in the phone-side check; all fixed (see DECISIONS 2026-12-05
  "Phone-side check hardened"): Orca instruction allowlist, compute budget caps, fee cap computed
  on the phone from chain.
- Verified: core 49, server 77 (+5: allowlist matches the Orca client, injected `lock_position`
  blocked, priority-fee / heap / duplicate compute-budget instructions blocked, raw-account fee
  quote equals `@orca-so/whirlpools-core` and the SDK quote), app 61 (+4: phone fee quote equals
  the server SDK quote, inflated server quote + 3× fee blocked, honest claim passes, no RPC → no
  fee). Typecheck clean (root + app). Android bundle export not re-run after this change.
- Open from the review (not fixed): `/alerts/subscribe` is unauthenticated and unbounded; rate
  limits and the free AI allowance are per instance without Upstash.

## 2026-12-05 07:00 UTC — local server run + APK build config (local session)

- Server ran locally (keyless CoinGecko, public mainnet RPC, port 3750): `/health`, `/pools/{cbBTC/USDC}`,
  `/pools/{…}/volatility`, `/pools?token=cbBTC` (8 pools), `/plan` ($20, 7 days; σ daily ≈ 3.9 %),
  `/positions?owner=…` all 200 with live data; no server errors in the log. Seen: a SOL/USDC
  position labels SOL as `So11…1112` (symbol lookup for wSOL missing) — cosmetic, open.
- Added `app/eas.json` (development / preview / production, Android APK) and `docs/TEST_APK.md`
  (USB dev build with `adb reverse`, local release APK, EAS, push prerequisites).
- Verified: `eas.json` parses; `expo config` resolves (`com.yieldai.lp`, scheme `yieldailp`);
  `expo prebuild -p android --clean` succeeds. Gradle build not run yet. Release builds from
  prebuild are signed with the debug key (testing only).
- Next: install on a phone via the USB dev build (A in TEST_APK.md); EAS needs the owner's Expo
  login (`eas init` → projectId for push) and FCM credentials for push.

## 2026-12-05 07:20 UTC — CoinGecko Analyst plan verified live (local session)

- Local server with `COINGECKO_PLAN=pro` and the Analyst key in `server/.env.local` (never in the
  repo; the server log shows no key or key-bearing URL). `/health` reports `coingeckoPlan: pro`.
- Live, all 200: pool finder without a token → `mode: megafilter`, 20 Orca pools above the
  TVL/volume minimums (cbBTC/USDC first); token safety for cbBTC → `top_holders` works ("largest
  holder owns 19.4 %"), replacing "available with the Analyst plan"; volatility with
  `interval=minute` → 720 minute candles; hour volatility, pool overview and trending unchanged.
- Note: σ scaled from minute candles (≈ 14.4 %/day) is far above σ from hourly candles (≈ 3.9 %/day)
  — minute returns carry microstructure noise. The planner uses hourly σ (correct); minute σ is
  only fit for short-term spike detection, never for range width.

## 2026-12-05 07:52 UTC — emulator end-to-end with fakewallet (local session)

- Debug build on an Android emulator (API 36.1) against the local server (Analyst key, live
  mainnet), wallet = MWA `fakewallet` v2.1.1. Screens checked with real data: Home (CoinGecko pool
  list, Seeker block with SKR price, "no Genesis Token"), pool page with pool guard and token
  safety (top holders from the Analyst plan), range planner (720 hourly candles, σ 3.93 %/day),
  Alerts settings.
- Connect: MWA authorize → app shows the wallet. fakewallet reports "Verification failed" for
  `https://yieldai.app` — no Digital Asset Links file yet (added to DAPP_STORE.md checks).
- Sign-in message (AI assistant): wallet signs → server verifies → session with the free quota.
  The AI itself answers "provider not configured" (no AI key on the local server).
- Bug found and fixed: a USDC-only open of 1000 USDC comes back as two transactions (swap 853 B,
  open 986 B) and the phone-side check blocked the swap ("no Orca instruction references the
  chosen position"; rule from 00a6ec9, every tx had to touch the position). Now a tx of nothing
  but Orca swaps on the chosen pool may skip the position, and the bundle must reference it in at
  least one tx. Recorded data always fit in one tx, so tests never saw this; new live fixture
  `fixtures/server-tx-open-swap-live.json` (unsigned, never sent) + `open-swap.test.ts` (fails on
  the old check), server single-token test now runs the check. core 49, server 77, app 64 pass;
  typecheck clean. Re-run on the emulator: "✓ Checked on this phone", Sign enabled.
- Not done: no transaction was signed or sent (agent rule; fakewallet has no funds). Claim,
  close, rebalance and push still need the phone test.

## 2026-12-05 21:45 UTC — first mainnet test on a Seeker phone

- Seed Vault (`com.solanamobile.seedvaultimpl` 1.23.0) on the test Seeker crashes on every
  signature (`ARGON2_SALT_TOO_SHORT`, inside Seed Vault before any dApp payload is read); nothing
  was sent. Not caused by this app; the owner sees the same crash in another dApp.
- Added **Other wallet (Phantom, Solflare…)** on the home screen: Seeker Connect is configured with
  a `firstConnectWalletBaseUri` that resolves to no wallet, so it falls back to the Android MWA
  chooser. The choice persists (AsyncStorage `yieldai-lp.wallet-mode`); Disconnect resets it.
  Verified on the phone with Jupiter Mobile: connect, sign-in and signing both transactions work.
- Open with USDC only (≈ $20): the wallet signed both; the swap landed (`jMrrqcgM…`, 9.98 USDC →
  0.00022772 cbBTC), the open transaction never landed (status null, blockhash since expired). The
  app was then closed from recents while the wallet screen still covered it. Cause not proven:
  either the public RPC dropped it or the send had not happened yet. Fix: while waiting for
  confirmation the app now re-sends the same signed bytes every ~4 s (same signature, cannot land
  twice); test `rpc-resend.test.ts`. The signed open transaction simulates without error against
  the post-swap balances.
- UX note: Jupiter keeps its screen open after signing; the user has to switch back to the app.
- 21:52 UTC: open landed (`2JFrkraJ…`, ≈ $18, two-token mode); the earlier two failures were not
  enough tokens in the wallet (the app does not read balances yet).
- Jupiter leaves its approval sheet up after the session closes. In any-wallet mode the app now
  opens `yieldailp://wallet-return` after each wallet call (`+native-intent` keeps it from
  navigating). Verified on the phone with claim (`3VRSXgN8…`, 22:01:50 UTC): Android allowed the
  start (`BAL_ALLOW_VISIBLE_WINDOW`) and Jupiter's window was removed 18 ms after the session closed.

## 2026-12-08 19:36 UTC — rebalance on the phone: close rejected by slippage

- Rebalance of `DjQemy…` (price 2.6 % below the upper edge) failed at the close: Orca
  `InstructionError [2, Custom 6018]` (min amount not met). Close min cbBTC was 5064 raw; the
  position held ≈ 4750 by then — price rose > 0.5 % between building and sending. Near an edge the
  smaller token's amount swings ~20 % per 0.5 % of price. Nothing changed on chain.
- Close and rebalance now use 1 % slippage (`EXIT_SLIPPAGE_BPS`); the review sheet says so. RPC
  send errors are explained (`lib/rpc-errors.ts`: Whirlpool slippage, insufficient funds) instead of
  a bare "Transaction simulation failed". A fresh close builds and simulates clean on mainnet
  (2026-12-08 19:4x UTC) at 50 and 100 bps.

## 2026-12-08 20:00 UTC — wallet balance in the planner, collected fees on the result screen

- Rebalance confirmed on the phone (19:43 UTC: close `3TEMtKiV…`, swap + open `58nH7Q7q…`). The
  close collected 0.00000283 cbBTC + 0.133156 USDC of fees to the wallet; the new position holds
  only the principal (by design). No Yield AI fee: `FEE_RECIPIENT` empty for the phone test.
- Planner reads SOL and pool-token balances from the phone's RPC (`lib/balances.ts`), shows them,
  blocks Review when a token is short (same raw amounts the open request sends), warns below
  0.01 SOL (estimate for rent + fees) and offers "Use the most your wallet covers" (1 % margin).
- Result screen after claim / close / rebalance shows fees actually collected, read from the
  confirmed transaction's collect_fees inner transfers (`lib/collected.ts`), and the Yield AI fee
  from the checked transactions. Test fixture: the live rebalance close
  (`fixtures/rebalance-close-live.json`). Not yet seen on the phone.

## 2026-12-08 20:10 UTC — server deployed to Vercel

- Project `edbiz/yield-ai-lp` (rootDirectory `server`, Next.js), production
  **https://yield-ai-lp.vercel.app** (public; the team `*-edbiz.vercel.app` aliases sit behind
  Vercel login). Deployed with the CLI from this folder; `.vercelignore` uploads only `server/` and
  `packages/core/` (anchored paths: an unanchored `app/` also dropped `server/src/app`).
- Env (production): COINGECKO_API_KEY, COINGECKO_PLAN, ORCA_API_ENABLED, SOLANA_RPC_URL copied from
  the local `server/.env.local`; new CRON_SECRET and SESSION_SECRET; FEE_BPS=1000; **FEE_RECIPIENT
  not set** (fee off until the owner picks the address); no AI_* (assistant off); no Upstash.
- Smoke test 20:09 UTC: health, pools, pool, candles, plan, positions, seeker → 200; cron without
  secret → 401; `/tx/close` for the live test position builds and simulates clean on mainnet.
- Open: without UPSTASH_REDIS_REST_* alert subscriptions and AI credits live in function memory
  and are lost between invocations — push alerts need Upstash before the demo.
- `server/package.json` now lists `@types/node` and `typescript`: Vercel installs only the server
  workspace, not the root devDependencies.

## 2026-12-08 20:25 UTC — Yield AI fee on

- Owner chose the fee recipient `4HfKpcmwZoF2u1ZVmHBJ6496y8VjNZGTHpJQTLQZ2E4B` (system wallet; its
  USDC and cbBTC ATAs already exist, so users never pay their rent). Set as FEE_RECIPIENT on Vercel
  production (health: `fee.active: true`, 1000 bps) and pinned in the app build
  (`EXPO_PUBLIC_FEE_RECIPIENT`, git-ignored `app/.env.local`; the release build must carry it).
- Live check: claim / close for the new test position build and simulate clean; the fee is skipped
  there because 10 % of $0.0006 collected is under the $0.01 minimum. A real fee transfer has not
  been signed on the phone yet.

## 2026-12-10 21:10 UTC — redesign, featured pools, first claim on the new UI

- App redesigned in the Yield AI Mobile style (light theme, Inter, big numbers, one main button,
  details under Show/Hide). Home without a wallet shows four featured pools from the new
  `GET /api/v1/pools/featured` (deployed to production, checked live); with a wallet it shows
  positions, unclaimed fees and deterministic advisor suggestions (`app/lib/advisor.ts`).
- Claim signed on the phone through the dev build at 21:00:03 UTC (`3T54TRDb…`): ok, 0.0605 USDC +
  0.00000125 cbBTC to the wallet. No Yield AI fee: local server has no FEE_RECIPIENT, and each
  share was ≈ $0.006 < $0.01 minimum. A real fee transfer is still untested.
- Next steps for whoever continues: `docs/HANDOFF.md`.

## 2026-12-11 09:00 UTC — production assistant, step 1

- Vercel listed all four AI variables and the session secret in Production. The active deployment
  was built after the variables were added. Unauthenticated production AI status returned 401
  with the wallet sign-in prompt. No environment changes or redeploy were needed for these checks.
- Restyled the assistant with editable starter questions, a fixed composer, wallet sign-in and
  a visible Standard mode disclosure. Conversations reset on wallet or incoming prompt changes.
  Failed requests preserve the draft. The new tests cover advisor-card and position prompts.
- Verified app TypeScript, assistant ESLint, 90 existing app tests plus 2 new screen tests, and
  77 server tests (2 optional fixture-recording tests skipped). Local Metro served the Android
  bundle with the production API URL, updated assistant, and no localhost:3750 API URL.
- Still pending: owner unlocks the connected Seeker and approves the Phantom sign-in message,
  then verify a real chat reply against production and both Ask AI entry points on device.

## 2026-12-12 19:32 UTC — NEAR Private chat on Seeker

- With owner approval, deployed the encrypted chat proxy to production. Standard also answered
  a real position question in the preceding test. Private starts a separate conversation and
  blocks sending until the phone verifies NEAR evidence. No response-signature claim.
- Seeker dev build against production, 2026-12-13 in Kazakhstan: Private persisted across
  launches. After wallet sign-in the attestation badge appeared. Range risk called
  `get_my_positions` and returned a decrypted cbBTC/USDC answer. Allowance went from 20 to 18.
- 94 app tests, 78 server tests (2 skipped), app and workspace typechecks, changed app TS/TSX
  lint passed. Android Expo export contains the local verifier (SHA-256 matched). Release APK
  and a live home suggestion remain to be tested. The SDK declares Node >=24.22.1, while
  local Node 24.18.0 built the browser verifier with a package engine warning.
- Correction to the 2026-12-05 entry: Wallet is 1.23.0 and Seed Vault is 1.1.2. Android exit
  history confirms repeated Seed Vault crashes on 2026-12-06. The Argon2 detail comes from
  the prior log. No fresh Seed Vault signature attempted. Keep the working wallet for the demo.

## 2026-12-14 10:08 UTC — Yield-first UI overhaul, GLDx/USDC featured pool, opening deposit tracking

- Rebuilt the mobile flow around yield, price risk, and USDC-only entry (`app/app/index.tsx`,
  `app/app/pool/[address].tsx`, `app/app/plan/[address].tsx`, `app/app/position/[mint].tsx`,
  `app/app/positions.tsx`, `app/app/alerts.tsx`, `app/app/about.tsx`, `app/app/pools.tsx`,
  `app/app/review.tsx`): moved wallet status/actions into a top-right pill + modal sheet, kept
  all 4 featured pools visible on Home with `$100` / `$1k` / `$10k` fee previews and 7-day
  realized volatility badges (`Lower / Medium / High price risk`, `app/components/price-risk.tsx`),
  and surfaced wallet balances/shortfalls directly in the deposit planner.
- Replaced `syrupUSDC/USDC` with `GLDx/USDC` (`5tGLudhm9pHtqbtfymvdarbD59AyMyYimXXwbFfzETV9`,
  Gold xStock) in `packages/core/src/config.ts` `FEATURED_POOLS`, with a client-side fallback
  (`app/lib/opportunities.ts` `currentSelection`) pinned to the exact pool address until `server/`
  is redeployed to Vercel Production.
- Fixed the AI advisor screen (`app/app/assistant.tsx`): added a high-contrast `Your question`
  composer, adjusted padding for the Android soft keyboard so input + `Send` remain visible, and
  taught `find_pools` (`app/lib/ai/tools.ts`) to accept `"featured"`.
- Added on-chain opening deposit tracking (`app/lib/opening.ts`, `app/lib/read-opening.ts`,
  `app/lib/rpc.ts`, `app/app/review.tsx`): saves plan-time token prices in the local journal on
  open and reads confirmed `increase_liquidity` transfers (supporting single-sided deposits and
  excluding pre-deposit swaps) to display `Opening deposit` vs current liquidity and unclaimed fees.
- Seeker status: on Android profile 12, Seeker Wallet (`GnPD…GY3K`, holding Seeker Genesis
  `#85450`) signed and connected cleanly; reloaded the updated dev bundle on Seeker via Metro
  (`localhost:8085`, `adb reverse`) and verified Home renders `GnPD…GY3K` and all 4 pools
  including `GLDx / USDC` with live data.
- Verified: `app` 19 test files / 103 tests passed, `packages/core` 5 files / 49 tests passed,
  `server` 11 files / 78 tests passed (2 optional RPC/fixture tests skipped), `tsc --noEmit` and
  changed-file ESLint/Prettier clean.
- Deployed `server/` to Vercel Production (`https://yield-ai-lp.vercel.app`, deployment
  `dpl_RU4pdrCgYxoMvfUCWrLPpsLtG8Jg`): verified `/api/v1/health` (`fee.active: true`, 1000 bps)
  and `/api/v1/pools/featured` serving `cbBTC/USDC`, `SOL/USDC`, `GLDx/USDC`, `NVDAx/USDC`
  directly without `syrupUSDC`, and pushed `night/2026-12-05`.

## 2026-12-15 19:28 UTC — Release APK, Markdown & Private default AI, classic icons, GitHub prep

- AI advisor (`app/components/markdown-text.tsx`, `app/app/assistant.tsx`): added clean Markdown
  rendering (bold, headings, bullets, ordered lists, inline code), switched default mode to
  `Private`, and placed `Private` / `Standard` mode buttons side-by-side (`84c8b8a`).
- App icons (`app/assets/images/`, `app/app.json`): exported classic Yield AI logo across all Expo
  icon sizes plus `store-icon-512.png` on `#FFFFFF`.
- Live Seeker demo run against production (`GnPD…GY3K`): opened `$20` `GLDx / USDC` position with
  atomic swap + open in 1 tx via Seed Vault fingerprint, verified live `Opening deposit`
  (`0.02918 GLDx + 9.9281 USDC ≈ $19.89`), verified `Private · Model attestation verified`
  Markdown answer + `Review close` action card + `Why did it move?` (`$28,891` trade).
- Extracted 4 UI screenshots into `docs/screenshots/`, updated `docs/DEMO.md` and `README.md`, and
  anonymised `fixtures/rebalance-close-live.json`.
- Built signed Android release APK (`arm64-v8a`, `x86_64`, `85,629,256` bytes) with
  `app/.env.local.prod` (`https://yield-ai-lp.vercel.app`): verified signer SHA-256
  `3eb1905832d2bd83c7c03a19834e1ba9a3c4f51aa87294cc3dad7d357d39de19`, `yield-ai-lp.vercel.app`,
  `4HfK…2E4B`, no `localhost:3750`, no CoinGecko key, and NEAR verifier HTML (`res/z7.html`).
- Verified: `app` 19 files / 103 tests passed, `packages/core` 5 files / 49 tests passed,
  `server` 11 files / 78 tests passed (2 skipped). Fast-forwarded `main` and published GitHub
  Release `v1.0.0`.
