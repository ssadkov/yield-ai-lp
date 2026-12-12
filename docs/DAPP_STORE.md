# Solana dApp Store readiness

Status 2026-12-05: checklist only; nothing below has been submitted. The Solana Mobile CLI has a
`release` command (`npx solana-mobile release --help`) that prepares a dApp Store release — use
it on a machine with the Android toolchain.

## Build

- [x] Release APK signed with a **dedicated release keystore** (never the Expo debug key). Keep
      the keystore and passwords out of the repo (`*.keystore`, `*.jks` are git-ignored); store
      them in a password manager. Losing the key means a new app listing.
      Created 2026-12-09 on the owner's machine: `~/.yieldai-keys/yield-ai-lp-release.jks`
      (alias `yield-ai-lp`, RSA 4096, valid to 2054) plus `yield-ai-lp-release.properties` with
      its passwords. The config plugin `app/plugins/with-release-signing.js` reads that file (or
      `$YIELDAI_LP_SIGNING_PROPERTIES`); without it the release build falls back to the debug key
      with a Gradle warning. Certificate SHA-256 (public; goes into `assetlinks.json`):
      `3E:B1:90:58:32:D2:BD:83:C7:C0:3A:19:83:4E:1B:A9:A3:C4:F5:1A:A8:72:94:CC:3D:AD:7D:35:7D:39:DE:19`
- [ ] `app.json`: `android.package` = `com.yieldai.lp` (set), `version` and `android.versionCode`
      bumped per release.
- [ ] Build-time env in the APK (public, not secret): `EXPO_PUBLIC_API_BASE` (deployed server),
      `EXPO_PUBLIC_SOLANA_RPC_URL`, `EXPO_PUBLIC_FEE_RECIPIENT`, `EXPO_PUBLIC_FEE_BPS_MAX=1000`.
- [ ] `eas.json` with a `production` profile (`buildType: apk`) if building with EAS, plus the
      EAS project id for push tokens (`extra.eas.projectId`).
- [ ] No debug menu: `expo-dev-client` is for development builds only.

## Store listing

- [ ] App icon 512×512 PNG; adaptive icon foreground/background (template placeholders today —
      replace `app/assets/images/*`).
- [ ] Banner 1200×600 and at least 4 phone screenshots (1080×1920+): pool finder, plan with the
      range band and scenarios, review & sign with the phone-side check, position with the
      rebalance sheet.
- [ ] Short description (≤ 80 chars): "Plan, open and watch Orca liquidity ranges; get a push before you leave the range."
- [ ] Long description: what it does, risks (100 % one token outside the range, estimates are
      estimates), the Yield AI fee (10 % of collected trading fees, pinned recipient, memo
      `yield-ai-lp:fee:v1`), "Data by CoinGecko".
- [ ] Category: Finance / DeFi. Contact email and website (yieldai.app).

## Privacy text (draft)

> Yield AI LP does not collect analytics or telemetry. To send alerts, the server stores your
> wallet address and the Expo push token of your phone; turning alerts off deletes that
> subscription. Market data requests go to our server, which calls CoinGecko; your wallet address
> is sent to our server to list your positions and to build transactions. In Standard chat, Yield AI
> and the provider can read your messages. Private chat encrypts messages on your phone for the
> verified NEAR model. Yield AI still sees wallet sign-in, position queries and usage metadata.
> Transactions are signed only in your wallet. Signed transactions
> are kept on your phone in a local journal so a send is never repeated.

## Policy checks

- [ ] Native app (Expo/React Native), not a web wrapper.
- [ ] Wallet via Mobile Wallet Adapter only; the app never asks for a seed phrase or private key.
- [ ] Fees disclosed before signing (review screen shows the Yield AI fee line).
- [ ] Seeker: Seeker Genesis Token badge and SKR price shown (Home).
- [ ] Test on a Seeker: connect, sign-in message, open, claim, close, rebalance, push tap.
- [ ] Wallet shows the app as verified: publish `https://yieldai.app/.well-known/assetlinks.json`
      for `com.yieldai.lp` with the release signing certificate's SHA-256. Without it the MWA
      authorize sheet says "Verification failed" (seen in fakewallet on the emulator, 2026-12-05).
