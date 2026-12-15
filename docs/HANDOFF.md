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
- Preserve Seed Vault data. On the test Seeker (Wallet 1.23.0, Seed Vault 1.1.2), the old
  user profile hit `ARGON2_SALT_TOO_SHORT` crashes; Android profile 12 with a freshly imported
  seed (`GnPD…GY3K`, Seeker Genesis `#85450`) signs cleanly. Jupiter via Other wallet also works.
- Standard chat is readable by the proxy. Private chat requires verified model attestation.
  The badge only covers model attestation. See `docs/AI_REUSE.md` for the scope.

## State now

**Server** (`server/`, Next.js) — deployed: **https://yield-ai-lp.vercel.app** (Vercel project
`edbiz/yield-ai-lp`, deploy with `npx vercel deploy --prod --yes` from the repo root).
Production env has the CoinGecko Analyst key, RPC, FEE_BPS=1000, FEE_RECIPIENT=`4HfK…2E4B`
(health shows `fee.active: true`). On 2026-12-11 Vercel Production listed all four AI variables
and `SESSION_SECRET`. The production alias points to a Ready deployment created after those
variables were added. The live AI status route requires wallet sign-in. Upstash is still unset.
The active `FEATURED_POOLS` list in `packages/core/src/config.ts` is now cbBTC/USDC, SOL/USDC,
`GLDx/USDC` (`5tGLudhm9pHtqbtfymvdarbD59AyMyYimXXwbFfzETV9`), and NVDAx/USDC. Redeployed `server/`
to Vercel Production on 2026-12-14 (`dpl_RU4pdrCgYxoMvfUCWrLPpsLtG8Jg`); `GET /api/v1/pools/featured`
now serves all four pools including `GLDx/USDC` directly (verified live).

**App** (`app/`, Expo SDK 58) — updated 2026-12-14 with the yield-first UI overhaul across all
screens (Home, Pool overview, Plan deposit, AI advisor + Android keyboard fix, Position detail with
on-chain `Opening deposit` tracking, Positions, Alerts, About, All pools, Review result).
- Checked live on Seeker against production (`GnPD…GY3K` with Genesis `#85450`):
  Home (4 pools incl. `GLDx / USDC`, `$100/$1k/$10k` toggle, idle USDC advisor card, wallet modal
  sheet), All pools (`Top` / `Trending`), Pool overview (`GLDx / USDC` Analyst checks), Plan deposit,
  Review & sign, atomic 1-tx `USDC only` open (`$20` `GLDx / USDC` via Seed Vault fingerprint),
  Position detail (`$19.84`, `Opening deposit ≈ $19.89`, `Why did it move?`), AI advisor (Private
  by default with NEAR attestation, Markdown formatting, `Review close` action card), Home with live
  position (`Claim` / `Manage`).
- Earlier live on-chain tx tests (pre-restyle UI, via Jupiter): rebalance (`58nH7Q7q…`), and
  claim (`3T54TRDb…`, 2026-12-10 21:00:03 UTC: 0.0605 USDC + 0.00000125 cbBTC; no Yield AI fee
  because local server had no `FEE_RECIPIENT` and 10 % share was < `MIN_FEE_USD = 0.01`).
- Not tested live yet: claim result screen with a real ≥ $0.01 Yield AI fee against production,
  rebalance sheet on the new UI, close tx completion, and push alerts (Upstash/Firebase unset).
- Tests (2026-12-15): app 103/103 (`cd app && npx vitest run`), core 49/49, server 78/78 (2
  optional fixture tests skipped), `tsc --noEmit` clean.

**Release signing** — keystore at `~/.yieldai-keys/yield-ai-lp-release.jks` + `.properties`
(owner's PC only), applied by `app/plugins/with-release-signing.js`. Cert SHA-256
`3E:B1:90:58:32:D2:BD:83:C7:C0:3A:19:83:4E:1B:A9:A3:C4:F5:1A:A8:72:94:CC:3D:AD:7D:35:7D:39:DE:19`.
Release build steps: `docs/TEST_APK.md` §B (~21 min, `NODE_ENV=production`, two ABIs).

## ⚠ Before any release build

`app/.env.local` currently holds the **production** copy (`app/.env.local.prod`) used for `v1.0.0`.
For local dev against `http://localhost:3750`, override `EXPO_PUBLIC_API_BASE` or restore local env.
Debug and release are signed with different keys: switching needs an uninstall (loses app data).

## Next steps, in order

1. **AI assistant on production.** Verified on Seeker with a dev build against production.
   Standard answered a position question. On 2026-12-13 Private verified the NEAR model,
   ran `get_my_positions` and decrypted a Range risk answer. Repeat on the release APK.
   Check the home advisor card on device when a suggestion is available.
2. **Restyle & UX overhaul:** done (`alerts`, `about`, `positions`, `pools`, `index`, `pool`,
   `plan`, `position`, `review`, `assistant` + `GLDx/USDC`), and `server/` redeployed to Vercel
   Production so `/api/v1/pools/featured` serves `GLDx/USDC` directly.
3. **Phone test pass on the new UI with Seeker Wallet (`GnPD…GY3K`) / Phantom** (owner signs):
   open from plan screen (small amount) → verify `Opening deposit` on live Position detail →
   review → claim result screen, rebalance sheet, close. To see a real Yield AI fee, the test must
   hit the **production** server (release build or `EXPO_PUBLIC_API_BASE` = prod) and collect
   ≥ $0.10 per token in fees.
4. **Push alerts** (needs owner accounts): Upstash Redis via the Vercel marketplace (server reads
   `UPSTASH_REDIS_REST_*`; a fallback to `KV_REST_API_*` was proposed, not written); Expo
   `eas-cli login` + `eas init`; Firebase `google-services.json` + FCM V1 key uploaded by the owner.
   Without Upstash, subscriptions and AI credits live in function memory and are lost.
5. **Release APK:** built and verified (`v1.0.0`, cert SHA-256 `3E:B1:90:58…DE:19`, production API
   `https://yield-ai-lp.vercel.app`, fee recipient `4HfK…2E4B`, NEAR verifier packaged). Install
   and smoke test after finishing demo recording (debug and release keys differ).
6. **Store/submission assets:** `assetlinks.json` on yieldai.app with the SHA-256 above; icon
   (`store-icon-512.png`) and 4 screenshots (`docs/screenshots/`) ready; banner (`1200×600`) and
   listing text (`docs/DAPP_STORE.md` open items).
7. **Submission:** screenshots added to README; `fixtures/rebalance-close-live.json` anonymised;
   GitHub Release `v1.0.0` with APK published on `main`. Remaining: attach final voiced demo video
   link to README/submission and flip `ssadkov/yield-ai-lp` visibility to public when ready.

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
