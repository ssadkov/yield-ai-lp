# Yield AI LP — product and technical spec

Status: draft 2026-12-05. Owner: Yield AI. Hackathon target: Long Tail (CoinGecko API × Superteam),
track **Seeker Mobile Apps**, build window 2026-12-01 … **2026-12-15 23:59 UTC** (submission deadline on
Superteam Earn), results 2026-12-22. Complimentary CoinGecko Analyst access until 2026-12-31.

## 1. What it is

A native Android app for Solana Seeker that helps a person run **Orca Whirlpool concentrated
liquidity positions** without watching charts all day.

**Any Orca Whirlpool pool is supported by design** — nothing in the code may assume BTC, a stable
quote token, or a particular pool. **cbBTC/USDC is the default and the demo pool**
(`HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM`, fee 0.04 %, tick spacing 4): the demo video goes
through it, and it is the pool the app opens on. Other pools are reached through the CoinGecko pool
finder (§4) and pass the pool guard (§4.3).

The loop the app owns:

1. **Plan** — pick a range from real volatility (CoinGecko OHLCV), see the estimated fee income,
   the expected time in range and what happens to the money if price leaves the range.
2. **Open** — one signed transaction from the phone's wallet (Mobile Wallet Adapter / Seed Vault).
3. **Watch** — the server checks positions every few minutes and sends a push notification when
   price nears an edge, leaves the range, comes back, or when cbBTC drifts from BTC.
4. **Act** — tap the notification → rebalance sheet → close the old range and open a new one
   around the current price; or claim fees; or close.

Non-custodial: positions are NFTs in the user's own wallet. The server only **builds unsigned
transactions**; the user's wallet is the only signer and the fee payer. The server never holds keys.

Out of scope for the hackathon: automatic rebalancing (needs an on-chain delegate — later, in the
Yield AI Safe program), any fee charged by Yield AI, iOS, pools other than Orca Whirlpools.

## 2. Who it is for

A Seeker owner who already holds BTC exposure or USDC and wants fee income from BTC volatility, but
cannot babysit a range. Would they use it next week? The founder intends to run his own position
with it from day one; the demo should show a real mainnet position.

## 3. Risk must be visible (non-negotiable UX rule)

- When price falls below the range, the position is **100 % token A** (cbBTC in the demo pool);
  above the range it is **100 % token B** (USDC). Say this in plain words, with the real token
  symbols, on the plan screen and the position screen.
- Fee APR is not profit. Always show the impermanent-loss scenario next to the fee estimate
  (price −20 %, −10 %, +10 %, +20 % at the end of the period, position vs simply holding).
- Every number shown carries its source (CoinGecko, Orca API, on-chain) and, for estimates, the
  word "estimate" and a one-line method. No invented numbers. Fixtures are labelled as such.

## 4. CoinGecko API — the primary data layer

Judges score "CoinGecko data at work" and reject integrations that exist only in the README.
**Design rule: market data comes from CoinGecko; current pool state comes from the chain; the
Orca API is optional.** The product must work with the Orca API switched off (env flag
`ORCA_API_ENABLED=false`): fee rate, tick spacing, sqrtPrice and active liquidity are read from the
Whirlpool account on-chain; volume, prices, history and token data come from CoinGecko. The Orca
API is only a cross-check (e.g. its `yieldOverTvl` next to our CoinGecko-based fee APR).

### 4.1 Features and the CoinGecko data behind each

Every feature below must visibly show "Data by CoinGecko" and must break (not silently fall back
to another source) if CoinGecko is removed — that is how a judge can tell the integration is real.

| # | Feature (what the user sees) | CoinGecko data |
| --- | --- | --- |
| 1 | **Pool finder** — Orca pools for any token, ranked by volume, liquidity and fee yield; trending pools | `search/pools`, `networks/solana/tokens/{mint}/pools`, `networks/solana/trending_pools`, `networks/solana/dexes/orca/pools` (filter `dex = orca`); megafilter on the Analyst plan |
| 2 | **Token safety check** before entering a long-tail pair — mint/freeze authority, holder concentration, pool age, liquidity | `networks/solana/tokens/{mint}/info`, `…/tokens/{mint}/top_holders` (Analyst), pool `created_at`, `reserve_in_usd` |
| 3 | **Range planner** — volatility from history, expected days in range, backtest, IL scenarios | `pools/{address}/ohlcv/{minute|hour|day}` |
| 4 | **Fee APR from market volume** — fees/day = volume24h × on-chain fee rate × our liquidity share | pool `volume_usd.h24` (+ h6/h1 for a "now vs day" trend) |
| 5 | **Position value in USD** for every token in the position, incl. long-tail ones | `simple/networks/solana/token_price/{mints}` (replaces Jupiter in the ported code) |
| 6 | **Peg alert** for wrapped/pegged tokens (cbBTC vs BTC, stablecoins vs $1, LSTs vs SOL × rate when known) — mapping mint → CoinGecko coin id kept in one config file | `simple/price`, `coins/{id}` / contract lookup for the mapping |
| 7 | **Volatility-spike alert** — realised vol of the last hours far above the planning σ → suggest a wider range | `pools/{address}/ohlcv/minute|hour` |
| 8 | **"What moved it"** line on the position screen — price change 1h/24h, large recent trades on the pool | pool `price_change_percentage`, `pools/{address}/trades` |
| 9 | Price chart with the range band and entry price | `pools/{address}/ohlcv/hour` |

Paths above are relative to `/onchain` (Pro/Demo) or to the GeckoTerminal base (no key); `simple/price`
and `coins/*` are non-onchain routes on the Pro/Demo base and have no keyless equivalent — use the
Demo key there in development or fixtures. **Verify every path, parameter and plan restriction
against https://docs.coingecko.com before coding it**, fix this table if something differs, and
record the fix in DECISIONS.md. Endpoints that need the Analyst plan must degrade gracefully (the
feature says "available with the Analyst plan"), never crash.

### 4.2 Fixtures

`fixtures/` holds real responses from 2026-12-04 ~20:35 UTC for the cbBTC/USDC pool. Add fixtures for
any new endpoint you use (capture them if the network allows; otherwise construct a minimal
response from the documented schema and name the file `*.synthetic.json`).

### 4.3 Pool guard (instead of an allowlist)

Any Orca Whirlpool may be planned and opened if it passes, with reasons shown to the user:
pool owned by the Whirlpool program on-chain; TVL and 24h volume above configurable minimums
(defaults $50k / $10k); token safety check (§4.1 #2) — freeze authority present = warning shown
before signing, mint authority present = warning; Token-2022 mints with transfer-fee or
transfer-hook extensions = blocked in MVP with a clear message. Default pool and minimums live in
one config file.

Base URLs and auth (verify against https://docs.coingecko.com before relying on them):

- Pro/Analyst: `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`.
- Demo: `https://api.coingecko.com/api/v3`, header `x-cg-demo-api-key`.
- No key, development only: `https://api.geckoterminal.com/api/v2` (same JSON:API shapes for the
  onchain routes, without the `/onchain` prefix). The client must take the base URL and key from
  env and support all three.

The key lives **only on the server**. Nothing in the app bundle may contain a CoinGecko key.
Attribution ("Data by CoinGecko" with a link) wherever CoinGecko data is shown, per the CoinGecko
attribution guide.

Orca's public API (`https://api.orca.so/v2/solana/pools/{address}?stats=24h,7d,30d`) supplies fee
rate, tick spacing and 24h/7d/30d fees (`yieldOverTvl`). On-chain account data (Whirlpool
`sqrtPrice`, `tickCurrentIndex`, active `liquidity`) is the authority for current price and for
alert triggers; CoinGecko is the authority for history, volatility and market context.

## 5. Math (all in `packages/core`, pure functions, unit-tested against fixtures)

- **Volatility.** Log returns of close prices; σ per candle; annualise with √(candles per year).
  Report daily σ. Fixture 2026-12-05: daily σ ≈ 3.1 %, annualised ≈ 59 % (30 daily candles).
- **Range from width.** Symmetric in log space around current price p: lower = p·e^(−w),
  upper = p·e^(+w), snapped to valid ticks for the pool's tick spacing (use
  `@orca-so/whirlpools-core` price↔tick helpers).
- **Expected days in range (heuristic).** Random walk without drift: E[T] ≈ (w / σ_daily)² days for
  half-width w in log terms. Label as an estimate. Example at σ 3.1 %: ±5 % ≈ 2.6 d, ±10 % ≈ 10 d,
  ±20 % ≈ 42 d.
- **Target days → width.** Inverse of the above, w = σ_daily·√days, then snap to ticks.
- **Position liquidity.** From deposit amounts and range, via whirlpools-core quote functions
  (`increaseLiquidityQuote*` family) — do not hand-roll the CLMM formulas where the SDK has them.
- **Fee estimate while in range.** fees/day ≈ poolFees24h · L_pos / (L_active + L_pos), where
  L_active is the pool's active liquidity at the current tick (on-chain) and poolFees24h =
  CoinGecko volume24h · on-chain feeRate (Orca's own fee stats only as a displayed cross-check).
  Assumes other LPs' liquidity is constant — say so.
- **Backtest.** Over the last N days of hourly candles (CoinGecko): share of hours the close was
  inside [lower, upper]; estimated fees = Σ in-range hours × hourly fee share (same formula, using
  each candle's USD volume × fee rate); end value of the position vs holding the initial amounts;
  number of times a rebalance would have been needed. Output assumptions alongside results.
- **Impermanent loss scenarios.** Value of the position at price p' (amounts from the CLMM math at
  p', clamped to the range edges) vs the value of the initial amounts held, for p' = p·{0.8, 0.9,
  1.1, 1.2} and at the two range edges.
- **Edge proximity.** For alerts: d = min(ln(price/lower), ln(upper/price)) / w. Near edge when
  d < nearEdgeThreshold (default 0.25, i.e. the last quarter of the half-width).

## 6. Architecture

```
yield-ai-lp/
  app/            Expo (React Native) app scaffolded from the official Solana Mobile template
                  (npx solana-mobile@latest create → Expo Kit Minimal). Talks ONLY to server/.
  server/         Next.js (App Router) API, deployable to Vercel. Holds the CoinGecko key,
                  builds unsigned Orca transactions, runs the alert cron, sends Expo push.
  packages/core/  Pure TypeScript: CoinGecko client, Orca API client, math, types. No secrets,
                  no I/O beyond fetch with injectable base URL. Used by server/.
  fixtures/       Real API responses captured 2026-12-05 for offline tests.
  reference/      Code ported from the private yieldai.app repo (pre-1 Dec work), for reuse.
  docs/           SPEC, TASKS, PROGRESS, DECISIONS.
```

npm workspaces for `server` and `packages/core`. `app/` keeps its own package.json (Metro and
workspaces fight; do not force it).

### Server API (v1, JSON, all responses include `sources[]` and `asOf`)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v1/pools?token={mint|symbol}&sort=volume|tvl|feeApr` | Pool finder (§4.1 #1), Orca only, with pool-guard verdicts |
| GET | `/api/v1/pools/trending` | Trending Orca pools on Solana (CoinGecko) |
| GET | `/api/v1/tokens/{mint}/safety` | Token safety check (§4.1 #2) |
| GET | `/api/v1/pools/{address}` | Overview: price, TVL, volume, on-chain fee rate, fee APR from CoinGecko volume, active liquidity, pool-guard verdict, CoinGecko attribution |
| GET | `/api/v1/pools/{address}/volatility?interval=hour&window=30d` | σ daily/annual, candles used |
| POST | `/api/v1/plan` | `{pool, amountUsd? , amountA?, amountB?, widthPct? , targetDays?}` → range (prices + ticks), liquidity, fees/day estimate, expected days in range, backtest, IL scenarios, plain-language risk lines |
| GET | `/api/v1/positions?owner=` | Orca positions of a wallet with status, edge proximity, value, unclaimed fees (port `reference/yieldai-orca/userPositions.route.ts`) |
| POST | `/api/v1/tx/open` | Unsigned transaction(s) to open a position (both tokens, or a single token with an Orca swap of the right share first) |
| POST | `/api/v1/tx/claim` | Unsigned harvest tx (port `whirlpoolActions.ts`) |
| POST | `/api/v1/tx/close` | Unsigned close tx (port) |
| POST | `/api/v1/tx/rebalance` | Ordered unsigned txs: close old → (swap to rebalance amounts) → open new range |
| POST | `/api/v1/alerts/subscribe` | `{owner, expoPushToken, settings}`; settings: nearEdgeThreshold, peg threshold, quiet hours |
| POST | `/api/v1/alerts/unsubscribe` | |
| GET | `/api/v1/cron/check-alerts` | Protected by `Authorization: Bearer $CRON_SECRET`; evaluates all subscriptions, sends push via Expo Push API, de-duplicates with a cooldown |

Every tx endpoint returns `{transactions: base64[], summary: {...human readable...}, expiresAt}`.
Transactions: the owner is the fee payer and the only signer; recent blockhash from the server's
RPC. The app must verify before signing (see §7).

Storage for alert subscriptions and position open-snapshots: an interface with two adapters —
in-memory/JSON file for development and tests, Upstash Redis REST (env-gated) for production.

### App

Screens: Connect (MWA) → Pool finder (search any token, trending, default cbBTC/USDC on top) →
Pool (overview, token safety, price chart with the planned range band, "Data by CoinGecko") → Plan (width slider or "how long should it stay in range", backtest, IL scenarios,
risk text) → Review & sign → Positions → Position detail (claim / close / rebalance) → Alerts
settings → About.

Notifications: `expo-notifications`; a notification carries a deep link
`yieldailp://position/{positionMint}?action=rebalance`.

## 7. Transaction safety in the app (port the pattern from the Yield AI savings app)

Before asking the wallet to sign, the app checks every transaction returned by the server:
the user is the only signer and the fee payer; only allowlisted programs appear (Orca Whirlpool
`whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc`, SPL Token, Token-2022, Associated Token, System,
Compute Budget, Memo); token transfers only to the pinned Yield AI fee recipient within the
pinned share (§8); size ≤ 1232 bytes; the pool and position in the instructions match what the
user chose. Signed bytes are written to a local journal before sending, and an unresolved send
blocks new actions until it is resolved — never sign the same intent twice.

## 8. Yield AI fee on claimed LP fees

Owner decision 2026-12-05: when the user claims (or closes/rebalances, which also collects fees),
a share of the **collected trading fees** goes to Yield AI in the same transaction. Principal and
Orca reward emissions are never touched.

- Config (server env): `FEE_BPS` = **1000 (10 %, owner decision 2026-12-05)**; the fee is active only
  when `FEE_BPS > 0` and `FEE_RECIPIENT` is set (no recipient yet → no fee instructions),
  `FEE_RECIPIENT` (Yield AI wallet; the fee goes to its associated token account for each token).
- Transaction layout: Orca harvest/close instructions first, then for each fee token with a
  non-zero share: `transferChecked` from the user's ATA to the recipient's ATA, amount =
  floor(quoted fee owed × FEE_BPS / 10 000), then one Memo instruction `yield-ai-lp:fee:v1`
  (so fees paid per wallet can be counted from chain later). Fees only grow between quote and
  execution, so the transfer never exceeds what the harvest just delivered.
- If the recipient's ATA for a token does not exist, **skip the fee for that token** (never make
  the user pay rent for our account). Skip shares worth < $0.01 (CoinGecko price).
- The app pins `EXPO_PUBLIC_FEE_RECIPIENT` and `EXPO_PUBLIC_FEE_BPS_MAX` at build time and its
  transaction check (§7) allows a token transfer **only** to that recipient's ATA and only up to
  that share of the quoted fees — a compromised server cannot redirect or inflate it. The review
  screen shows the fee line in plain words: "Yield AI fee: 0.42 USDC (X % of the fees you claim) —
  this pays for your AI assistant."
- README states the fee and how to verify it on chain.

## 9. AI assistant (reuse of the Yield AI private advisor)

Yield AI already runs a private advisor at yieldai.app/agent — public repo
https://github.com/ssadkov/yield-ai-agent (MIT): NEAR AI Cloud models in a TEE, end-to-end
encrypted (client encrypts to the enclave key with `@noble/curves` + `@noble/ciphers`, our server
only forwards ciphertext and adds the API key), tools that read live data, an agent that proposes
and never signs, and AI credits funded by the fee on the user's yield. **Reuse that design here;
copy files with attribution instead of re-inventing.** Read its README, `src/lib/advisor/`
(`e2ee.ts`, `runTurn.ts`, `tools.ts`, `nearProxy.ts`, `proxyPolicy.ts`, `models.ts`) and
`src/lib/credits/` first.

- **What it does for LP:** answers grounded in CoinGecko + chain data with sources ("why did my
  position leave the range?", "what width for a week?", "is this token safe to LP?", "what did I
  earn?"), explains an alert, explains a transaction, and proposes an action (open / rebalance /
  claim / close) as an action card that opens the normal Review & sign screen. It never builds or
  signs transactions itself.
- **Tools (client-executed, call this repo's server API):** `get_pool`, `find_pools`,
  `token_safety`, `plan_range`, `get_my_positions`, `explain_alert`, `explain_transaction`,
  `propose_action`. Every tool result carries `sources[]`; the model must cite them.
- **Privacy:** E2EE mode in the app, ported from `e2ee.ts` (pure JS; needs
  `react-native-get-random-values`). If E2EE cannot be made to work in React Native in time,
  ship "standard" mode through the same server proxy and label it honestly in the UI ("not
  end-to-end encrypted"); never claim privacy that is not there. Known upstream issue since
  2026-12-03: NEAR answer-signature verification fails on the request hash
  (nearai/inference-sdk#204) — show the attestation badge, not a signature-verified badge, until
  it is fixed.
- **Provider config (server env):** `AI_PROVIDER=near|openai_compatible`, `AI_BASE_URL`,
  `AI_API_KEY`, `AI_MODEL`. No key in this repo; tests use a mocked provider.
- **Credits:** a small free daily allowance per wallet (sign-in = one Solana `signMessage`, as in
  yield-ai-agent), plus credits from the Yield AI fee the wallet has paid on LP claims (count
  transfers carrying the `yield-ai-lp:fee:v1` memo to `FEE_RECIPIENT`). Story for the demo:
  **"your LP fees pay for your AI."**

## 10. Hackathon submission requirements (from the track page, 2026-12-05)

- Public GitHub repo; installable APK linked from the README (a GitHub release works).
- Demo video ≤ 3 min showing the wallet flow on Seeker, an Android device, or an emulator with the
  Fake Wallet.
- README: setup steps, `.env.example` (no real keys), "How CoinGecko API is used", "How Solana
  Mobile is used", 2–4 screenshots/GIFs, and what was built from 1 Dec onwards.
- Start from an official Solana Mobile template (required); a template with a new skin is not
  enough. Native app only — wrapped web apps/PWAs are rejected.
- Wallet flow must work when a judge installs the APK. Integrations must be in the code.
- Bonus: Seeker-specific features (SKR, Seeker Genesis Token), dApp Store readiness.
