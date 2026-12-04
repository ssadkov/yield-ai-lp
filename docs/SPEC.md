# Yield AI LP — product and technical spec

Status: draft 2026-12-05. Owner: Yield AI. Hackathon target: Long Tail (CoinGecko API × Superteam),
track **Seeker Mobile Apps**, build window 2026-12-01 … 2026-12-15, results 2026-12-22.

## 1. What it is

A native Android app for Solana Seeker that helps a person run **Orca Whirlpool concentrated
liquidity positions** without watching charts all day. First pool: **cbBTC/USDC**
(`HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM`, fee 0.04 %, tick spacing 4).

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

- When price falls below the range, the position is **100 % cbBTC**; above the range it is
  **100 % USDC**. Say this in plain words on the plan screen and the position screen.
- Fee APR is not profit. Always show the impermanent-loss scenario next to the fee estimate
  (price −20 %, −10 %, +10 %, +20 % at the end of the period, position vs simply holding).
- Every number shown carries its source (CoinGecko, Orca API, on-chain) and, for estimates, the
  word "estimate" and a one-line method. No invented numbers. Fixtures are labelled as such.

## 4. CoinGecko API — where it does real work

Judges score "CoinGecko data at work" and reject integrations that exist only in the README.

| Use | Endpoint (CoinGecko API, onchain = GeckoTerminal data) |
| --- | --- |
| Pool overview: price, TVL (reserve), 24h volume, price change | `GET /onchain/networks/solana/pools/{address}` |
| Volatility and backtest | `GET /onchain/networks/solana/pools/{address}/ohlcv/{day|hour|minute}` |
| Recent flow / sell pressure on the pool | `GET /onchain/networks/solana/pools/{address}/trades` |
| Pool discovery for a token (later pools) | `GET /onchain/search/pools?query=…&network=solana`, `/onchain/networks/solana/tokens/{mint}/pools` |
| cbBTC vs BTC peg alert | `GET /simple/price?ids=bitcoin,coinbase-wrapped-btc,usd-coin&vs_currencies=usd` |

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
  L_active is the pool's active liquidity at the current tick (on-chain) and poolFees24h comes from
  Orca stats (or volume24h · feeRate from CoinGecko volume). Assumes other LPs' liquidity is
  constant — say so.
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
| GET | `/api/v1/pools/{address}` | Overview: price, TVL, volume, fee rate, fee APR 24h/7d/30d, active liquidity, CoinGecko attribution |
| GET | `/api/v1/pools/{address}/volatility?interval=hour&window=30d` | σ daily/annual, candles used |
| POST | `/api/v1/plan` | `{pool, amountUsd? , amountA?, amountB?, widthPct? , targetDays?}` → range (prices + ticks), liquidity, fees/day estimate, expected days in range, backtest, IL scenarios, plain-language risk lines |
| GET | `/api/v1/positions?owner=` | Orca positions of a wallet with status, edge proximity, value, unclaimed fees (port `reference/yieldai-orca/userPositions.route.ts`) |
| POST | `/api/v1/tx/open` | Unsigned transaction(s) to open a position (both tokens, or USDC-only with an Orca swap first) |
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

Screens: Connect (MWA) → Pool (overview, price chart with the planned range band, "Data by
CoinGecko") → Plan (width slider or "how long should it stay in range", backtest, IL scenarios,
risk text) → Review & sign → Positions → Position detail (claim / close / rebalance) → Alerts
settings → About.

Notifications: `expo-notifications`; a notification carries a deep link
`yieldailp://position/{positionMint}?action=rebalance`.

## 7. Transaction safety in the app (port the pattern from the Yield AI savings app)

Before asking the wallet to sign, the app checks every transaction returned by the server:
the user is the only signer and the fee payer; only allowlisted programs appear (Orca Whirlpool
`whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc`, SPL Token, Token-2022, Associated Token, System,
Compute Budget, Memo); size ≤ 1232 bytes; the pool and position in the instructions match what the
user chose. Signed bytes are written to a local journal before sending, and an unresolved send
blocks new actions until it is resolved — never sign the same intent twice.

## 8. Hackathon submission requirements (from the track page, 2026-12-05)

- Public GitHub repo; installable APK linked from the README (a GitHub release works).
- Demo video ≤ 3 min showing the wallet flow on Seeker, an Android device, or an emulator with the
  Fake Wallet.
- README: setup steps, `.env.example` (no real keys), "How CoinGecko API is used", "How Solana
  Mobile is used", 2–4 screenshots/GIFs, and what was built from 1 Dec onwards.
- Start from an official Solana Mobile template (required); a template with a new skin is not
  enough. Native app only — wrapped web apps/PWAs are rejected.
- Wallet flow must work when a judge installs the APK. Integrations must be in the code.
- Bonus: Seeker-specific features (SKR, Seeker Genesis Token), dApp Store readiness.
