# Yield AI LP

A Seeker app for any Orca Whirlpool liquidity position (`cbBTC/USDC`, `SOL/USDC`, `GLDx/USDC`, `NVDAx/USDC`,
or any long-tail Orca pool): plan a range from real volatility, open with **USDC only** from your phone's
wallet, get alerts before price leaves the range, and ask a hardware-verified **Private AI advisor**.
Market data by [CoinGecko API](https://www.coingecko.com/en/api). Non-custodial: positions stay in
your wallet, the server only builds unsigned transactions.

Built for the Long Tail hackathon (CoinGecko API × Superteam), Seeker Mobile Apps track.

**Status: live on Solana mainnet** (`https://yield-ai-lp.vercel.app`). See [docs/SPEC.md](docs/SPEC.md),
[docs/TASKS.md](docs/TASKS.md) and [docs/PROGRESS.md](docs/PROGRESS.md).

- Demo video: [Live Mainnet Demo on YouTube (2:50)](https://youtu.be/59i2aueMK8A).
- APK: [Release v1.0.0 (`app-release.apk`)](https://github.com/ssadkov/yield-ai-lp/releases/tag/v1.0.0) (signed Seeker release build, cert SHA-256 `3E:B1:90:58:32:D2:BD:83:C7:C0:3A:19:83:4E:1B:A9:A3:C4:F5:1A:A8:72:94:CC:3D:AD:7D:35:7D:39:DE:19`).
- Demo script: [docs/DEMO.md](docs/DEMO.md).

## Layout

- `app/` — Android app (Expo, from the official Solana Mobile template), Mobile Wallet Adapter.
- `server/` — API: CoinGecko and Orca data, range planning, unsigned transactions, alerts.
- `packages/core/` — data clients and math shared by the server.
- `fixtures/` — real API responses captured 2026-12-05, used by tests.
- `reference/yieldai-orca/` — Orca code ported from Yield AI's web app (written before 2026-12-01),
  kept unchanged for provenance. Everything else in this repo is new work from 2026-12-05.

## What it does

1. **Compare & find pools.** Compare **cbBTC/USDC**, **SOL/USDC**, **GLDx/USDC** (Gold xStock) and
   **NVDAx/USDC** on Home with `$100` / `$1k` / `$10k` fee previews and 7-day price risk before connecting,
   or search any token via CoinGecko (`Top` / `Trending`).
2. **Check it.** Token safety (mint/freeze authority, Token-2022 transfer fee or hook, holder
   concentration, GeckoTerminal trust score) and the pool guard (Whirlpool program owner, TVL and
   volume minimums, pool age).
3. **Plan.** Pick "stay in range for N days" or a ±width. The plan uses CoinGecko hourly OHLCV
   volatility, snaps the range to the pool's ticks, estimates fees from CoinGecko 24h volume × the
   on-chain fee rate × your share of active liquidity, estimates days in range, backtests the last
   30 days, and shows what the position is worth vs holding at −20 %…+20 % and at both edges.
4. **Open.** The server builds unsigned Orca transactions (one or two, with an Orca swap first if
   you deposit one token). The phone checks every transaction, then your wallet signs.
5. **Watch.** A cron checks positions every 5 minutes and sends a push when price nears an edge,
   leaves the range, comes back, when volatility spikes, when trading volume drops, or when
   cbBTC/USDC/USDT drifts from its peg.
6. **Act.** Tap the push → the position opens with the rebalance sheet: close → swap → open around
   the current price. Or claim fees, or close.
7. **Ask.** An AI assistant answers from CoinGecko and chain data with sources and proposes
   actions as cards that open the same Review & sign flow. It never signs. Select **Start a
   private chat** to verify the NEAR model on your phone and encrypt the conversation. Standard
   sends readable text through Yield AI. Both modes use the wallet and market APIs.
   [Privacy and verification details](docs/AI_REUSE.md)

## How CoinGecko API is used

CoinGecko is the data layer. Every feature below breaks visibly (shows the CoinGecko error) when
CoinGecko is unavailable instead of falling back to another source. The key lives only on the
server ([packages/core/src/coingecko/client.ts](packages/core/src/coingecko/client.ts)); the app
bundle contains no key (checked on the exported Android bundle).

| Feature | Endpoint(s) | Code |
| --- | --- | --- |
| Pool finder, ranked by volume / TVL / fee APR | `onchain/search/pools`, `onchain/networks/solana/tokens/{mint}/pools`, `onchain/networks/solana/dexes/orca/pools`; `onchain/pools/megafilter` (Analyst plan: TVL/volume minimums) | [server/src/lib/finder.ts](server/src/lib/finder.ts) |
| Trending pools | `onchain/networks/solana/trending_pools` | [server/src/app/api/v1/pools/trending/route.ts](server/src/app/api/v1/pools/trending/route.ts) |
| Pool overview (TVL, volume h1/h6/h24, price change, pool age) | `onchain/networks/solana/pools/{address}?include=base_token,quote_token,dex` | [server/src/lib/pool.ts](server/src/lib/pool.ts) |
| Token safety | `onchain/networks/solana/tokens/{mint}/info`; `…/top_holders` (Analyst plan; says so when unavailable) | [packages/core/src/guard.ts](packages/core/src/guard.ts) |
| Volatility, range planner, backtest, price chart | `onchain/networks/solana/pools/{address}/ohlcv/hour?currency=token&token={mintA}` | [server/src/lib/history.ts](server/src/lib/history.ts), [packages/core/src/math/](packages/core/src/math/) |
| Fee APR / fees per day from market volume | pool `volume_usd.h24` × on-chain fee rate | [packages/core/src/math/fees.ts](packages/core/src/math/fees.ts) |
| USD value of every position token (any pool) | `onchain/simple/networks/solana/token_price/{mints}` | [server/src/lib/positions.ts](server/src/lib/positions.ts) |
| Peg alerts (cbBTC vs BTC, stablecoins vs $1) | `simple/price` (map in [packages/core/src/config.ts](packages/core/src/config.ts)) | [server/src/lib/alerts/run.ts](server/src/lib/alerts/run.ts) |
| Volatility-spike and volume-drop alerts | hourly OHLCV (last 24 h vs 30 d σ), pool `volume_usd.h6` vs `h24` | [server/src/lib/alerts/](server/src/lib/alerts/) |
| AI assistant answers | all of the above through the server's API, cited as sources | [app/lib/ai/tools.ts](app/lib/ai/tools.ts) |

Plans: `COINGECKO_PLAN=pro` (Analyst, header `x-cg-pro-api-key`), `demo` (`x-cg-demo-api-key`),
or `none` (keyless GeckoTerminal base, development only). Analyst-only endpoints return a typed
"needs the Analyst plan" result instead of failing. Every API response carries `sources[]`,
`asOf` and the attribution "Data by CoinGecko"; the app shows it next to the data.

## How Solana Mobile is used

- **Template:** `app/` was generated with the official Solana Mobile CLI from the
  `expo-kit-minimal` template; the first app commit is the unmodified template (see
  [docs/DECISIONS.md](docs/DECISIONS.md) for the exact command).
- **Mobile Wallet Adapter / Seed Vault:** connect, `signTransactions` (sign only) and
  `signMessages` through the template's Seeker Connect provider
  ([app/components/seeker-wallet-provider.tsx](app/components/seeker-wallet-provider.tsx)). On a
  Seeker the wallet signs with Seed Vault.
- **Phone-side transaction check** before the wallet sees anything
  ([packages/core/src/tx/inspect.ts](packages/core/src/tx/inspect.ts),
  [app/lib/tx-check.ts](app/lib/tx-check.ts)): your wallet is the fee payer and the only signer
  (plus a one-time position key created on the phone for opens); only Orca, SPL Token,
  Token-2022, Associated Token, System, Compute Budget and Memo programs; token transfers only to
  your own accounts or to the pinned Yield AI fee account within the pinned share; no approvals or
  authority changes; ≤ 1232 bytes. Signed bytes are journaled before sending; an unresolved send
  blocks new actions.
- **Push:** `expo-notifications`; alerts deep-link to `yieldailp://position/{mint}?action=rebalance`.

## Yield AI fee

When you claim, close or rebalance, **10 % of the trading fees you collect** goes to Yield AI in
the same transaction (`FEE_BPS=1000`). Your deposit and Orca reward emissions are never touched.
It pays for the AI assistant: fees you paid become AI credits.

- Layout: Orca instructions first, then `transferChecked` per fee token (floor(quoted fee × FEE_BPS
  / 10 000)) to the recipient's existing token account, then one Memo `yield-ai-lp:fee:v1`.
- No recipient configured, or `FEE_BPS=0` → no fee instructions at all. A token whose share is
  worth < $0.01, or where Yield AI has no token account, is skipped (you never pay our rent).
- The app pins the recipient and the maximum share at build time and refuses any other transfer.
- **Verify on chain:** look up the transactions of the recipient with memo
  `yield-ai-lp:fee:v1` (e.g. `getSignaturesForAddress` on your wallet returns the memo field).

## Setup

Requirements: Node 20+, npm.

```bash
npm install                 # root: installs server + packages/core workspaces
npm run typecheck && npm test
cp .env.example server/.env.local   # fill in values (never commit them)
cd server && npm run dev     # http://localhost:3000/api/v1/health

cd app && npm install && npx tsc --noEmit && npx vitest run
EXPO_PUBLIC_API_BASE=http://10.0.2.2:3000 npx expo run:android   # emulator; or build with EAS
```

Server env (see [.env.example](.env.example)): `COINGECKO_PLAN`, `COINGECKO_API_KEY`,
`SOLANA_RPC_URL`, `ORCA_API_ENABLED`, `CRON_SECRET`, `FEE_BPS`, `FEE_RECIPIENT`, `SESSION_SECRET`,
`AI_PROVIDER`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, optional `UPSTASH_REDIS_REST_URL/TOKEN`.
App env (public, baked into the APK): `EXPO_PUBLIC_API_BASE`, `EXPO_PUBLIC_SOLANA_RPC_URL`,
`EXPO_PUBLIC_FEE_RECIPIENT`, `EXPO_PUBLIC_FEE_BPS_MAX`.

Phone testing (USB dev build, local test APK, EAS profiles in [app/eas.json](app/eas.json)):
[docs/TEST_APK.md](docs/TEST_APK.md).

`server/vercel.json` schedules `/api/v1/cron/check-alerts` every 5 minutes (Vercel sends
`Authorization: Bearer $CRON_SECRET`).

## Tests

- `packages/core`: math against the 2026-12-05 fixtures (daily σ ≈ 3.1 % on 30 daily candles),
  CoinGecko client (bases, headers, plan gating, retries), on-chain decoders against real mainnet
  accounts, pool guard.
- `server`: every route with mocked CoinGecko and a **recorded read-only mainnet RPC fixture** —
  the tx builders run against real account state; tests decode every transaction and check signer,
  fee payer, programs, size and the fee transfers. Nothing is signed or sent.
- `app`: the phone-side check on server-built transactions, journal-before-send, wallet tampering,
  deep links, the AI agent loop and sign-in.

## Screenshots

| Home (`$100 / $1k / $10k` & Advisor) | Pool Overview (`GLDx / USDC`) | Live Position (`Opening deposit`) | Private AI Advisor (NEAR TEE) |
| :---: | :---: | :---: | :---: |
| ![Home](docs/screenshots/01-home.png) | ![GLDx Pool](docs/screenshots/02-pool-gldx.png) | ![Live Position](docs/screenshots/03-position-live.png) | ![Private AI](docs/screenshots/04-private-ai.png) |

## What was built from 1 Dec

Everything in this repository except `reference/` (Orca code from Yield AI's web app written
before 2026-12-01, kept unchanged for provenance; `server/` adapts it). The AI assistant reuses
parts of [yield-ai-agent](https://github.com/ssadkov/yield-ai-agent) (MIT, Yield AI) — see
[docs/AI_REUSE.md](docs/AI_REUSE.md). Daily log: [docs/PROGRESS.md](docs/PROGRESS.md).

## Risk

Concentrated liquidity is not a savings product. If the price falls below your range, the position
is entirely cbBTC; above it, entirely USDC. Fee estimates are estimates. Nothing here is financial
advice.
