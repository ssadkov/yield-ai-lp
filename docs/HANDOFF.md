# Handoff — what to do next (written 2026-12-10 ~21:10 UTC)

For the next agent picking this repo up cold. Read this, then `docs/TASKS.md` (milestones),
the tail of `docs/PROGRESS.md` (log), `docs/SPEC.md` (rules), `docs/DAPP_STORE.md`, `docs/DEMO.md`.

**Deadline: CoinGecko Long Tail hackathon, Seeker Mobile Apps track — submit by 2026-12-15 23:59 UTC.**
The repo `ssadkov/yield-ai-lp` is private until submission; working branch `night/2026-12-05`.

## Ground rules (from the owner)

- The owner signs every transaction on the phone. Never sign, send or deploy without an explicit yes.
- No secrets in git, chat or logs: CoinGecko key, keystore + passwords, NEAR `AI_API_KEY`
  (the owner enters it in Vercel themselves), Vercel env values.
- No invented data. Every number in the UI comes from CoinGecko / chain and says so.
- Don't edit `reference/` (pre-1-Dec ported code, kept for provenance).
- Never suggest clearing Seed Vault data. Seed Vault signing crashes on the owner's Seeker
  (Argon2 bug in SV 1.23.0) — test with **Phantom via "Other wallet"**.
- AI wording must not claim end-to-end encryption (chat is "Standard mode", proxied by our server).

## State now

**Server** (`server/`, Next.js) — deployed: **https://yield-ai-lp.vercel.app** (Vercel project
`edbiz/yield-ai-lp`, deploy with `npx vercel deploy --prod --yes` from the repo root).
Production env has the CoinGecko Analyst key, RPC, FEE_BPS=1000, FEE_RECIPIENT=`4HfK…2E4B`
(health shows `fee.active: true`). On 2026-12-11 Vercel Production listed all four AI variables
and `SESSION_SECRET`. The production alias points to a Ready deployment created after those
variables were added. The live AI status route requires wallet sign-in. Upstash is still unset.
New this session: `GET /api/v1/pools/featured` (cbBTC/USDC, SOL/USDC, syrupUSDC/USDC, NVDAx/USDC —
list in `packages/core/src/config.ts` `FEATURED_POOLS`), deployed and checked live.

**App** (`app/`, Expo SDK 58) — redesigned 2026-12-10 in the Yield AI Mobile style (light theme,
Inter, big numbers, one main button, details under `Spoiler`). Commits `4fada98`, `2a7a6f3`, `ffc262e`.
- Checked on the phone (dev build): home without wallet, pool, plan, home with wallet
  (positions + Claim/Manage), position screen.
- Claim tested live 2026-12-10 21:00:03 UTC, tx `3T54TRDbGCEzcMhpYHTiki4Th8rMMSKdUfgojYgcycKrntMLUSPKyhcNMbGyHVEqoAV7Qmi4XZGtDaZDaAdC3HLz`: ok, wallet got
  0.0605 USDC + 0.00000125 cbBTC. **No Yield AI fee was sent**, for two expected reasons: the dev
  build talks to the local server where FEE_RECIPIENT is empty, and each token's 10 % share was
  ≈ $0.006, under `MIN_FEE_USD = 0.01` (`server/src/lib/tx/fee.ts`). A real fee transfer has
  still never happened.
- Not seen on the phone yet: review screen redesign (it now auto-builds + checks the unsigned
  txs on open), result screen, rebalance sheet, close, advisor cards (none trigger for the
  current in-range position), assistant, alerts, about.
- Tests: app 90/90 (`cd app && npx vitest run`), server 77/77 (`npm run test --workspace server`),
  `npx tsc --noEmit` clean. Lint: one old error in `components/notification-router.tsx`
  (`AndroidImportance` import/namespace) — untouched, decide if it's a real bug.

**Release signing** — keystore at `~/.yieldai-keys/yield-ai-lp-release.jks` + `.properties`
(owner's PC only), applied by `app/plugins/with-release-signing.js`. Cert SHA-256
`3E:B1:90:58:32:D2:BD:83:C7:C0:3A:19:83:4E:1B:A9:A3:C4:F5:1A:A8:72:94:CC:3D:AD:7D:35:7D:39:DE:19`.
Release build steps: `docs/TEST_APK.md` §B (~21 min, `NODE_ENV=production`, two ABIs).

## ⚠ Before any release build

`app/.env.local` currently points at the **local** server (`http://localhost:3750`) for dev.
The production copy is `app/.env.local.prod` (both git-ignored). Restore it first:
`Copy-Item app/.env.local.prod app/.env.local -Force`, then verify the bundle contains
`yield-ai-lp.vercel.app` and `4HfK…` and not `localhost:3750` (see TEST_APK.md).
Debug and release are signed with different keys: switching needs an uninstall (loses app data).

## Next steps, in order

1. **AI assistant on production.** The assistant restyle is implemented. On a dev build
   running against the production API, sign a login message with Phantom and send the prefilled
   question from a position. Also check the home advisor card when a suggestion is available.
   Confirm the configured NEAR model (`z-ai/glm-5.3-flash`) and a real answer on the Seeker.
   The presence of the Vercel variables alone does not verify the provider or its key.
2. **Finish the restyle:** `alerts`, `about`, `positions` (list), `pools` check.
   Use `components/ui.tsx` (`Spoiler`, `BigNumber`, `Pill`, `Label`, `TokenPair`) and the sticky
   bottom-button pattern from `app/app/pool/[address].tsx`.
3. **Phone test pass with Phantom** (owner signs): review screen → claim result screen,
   rebalance sheet, an open from the plan screen (small amount), close. To see a real Yield AI
   fee, the test must hit the **production** server (release build or `EXPO_PUBLIC_API_BASE`
   = prod) and collect ≥ $0.10 per token in fees.
4. **Push alerts** (needs owner accounts): Upstash Redis via the Vercel marketplace (server reads
   `UPSTASH_REDIS_REST_*`; a fallback to `KV_REST_API_*` was proposed, not written); Expo
   `eas-cli login` + `eas init`; Firebase `google-services.json` + FCM V1 key uploaded by the owner.
   Without Upstash, subscriptions and AI credits live in function memory and are lost.
5. **Release APK:** restore prod env (above), build, verify signer + bundle, install, smoke test.
6. **Store/submission assets:** `assetlinks.json` on yieldai.app with the SHA-256 above; icon,
   banner, ≥ 4 screenshots (new design), listing text (`docs/DAPP_STORE.md` open items).
7. **Submission:** README screenshots, ≤ 3 min video (`docs/DEMO.md`, update it to the new
   flow: home → pool → plan → sign → position → claim/rebalance → AI), anonymise the wallet in
   `fixtures/rebalance-close-live.json`, make the repo public, GitHub release with the APK, submit
   before 2026-12-15 23:59 UTC.

## Dev setup gotchas

- Local server: `npm install` at the root after pulling (the Vercel Analytics PR added
  `@vercel/analytics`; missing it made every local route return 500). Server runs on :3750.
- Metro: start with `--clear` after changing `EXPO_PUBLIC_*`. Don't open `localhost:8081` in a
  browser — web SSR loops and Metro runs out of memory.
- Phone over USB: `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:3750 tcp:3750`; they drop
  whenever the phone reconnects ("Cannot reach the Yield AI LP server" in the app). If adb says
  "offline": `adb kill-server; adb start-server`.
- Open the dev build: `adb shell am start -a android.intent.action.VIEW -d "exp+yield-ai-lp://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081"`.
- Token logos: rewrite `coin-images.coingecko.com` → `assets.coingecko.com` (`logoUrl` in
  `components/ui.tsx`); the first host does not answer from the owner's network.
- Prettier: run it from `app/` on the files you changed only — a broad run rewrites untouched
  files (line endings).
