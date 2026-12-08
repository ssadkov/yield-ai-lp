# Testing on an Android phone

Three ways, from the quickest to the one judges install. Any Android phone with a Mobile Wallet
Adapter wallet (Phantom, Solflare, Seed Vault on Seeker) can sign; a Seeker is needed only for the
Seeker-specific parts (Genesis Token badge).

The app reads these at build time (public values, not secrets):

| Variable | Value |
| --- | --- |
| `EXPO_PUBLIC_API_BASE` | the server, e.g. `http://localhost:3750` (A) or `https://…` (B, C) |
| `EXPO_PUBLIC_SOLANA_RPC_URL` | optional; public mainnet by default |
| `EXPO_PUBLIC_FEE_RECIPIENT` | same address as the server's `FEE_RECIPIENT`; empty = no fee allowed |
| `EXPO_PUBLIC_FEE_BPS_MAX` | `1000` (10 %) |

Put them in `app/.env.local` (git-ignored) for A and B, or in EAS environment variables for C.

## A. Development build over USB (no deploy needed)

The phone loads the JS from Metro on this PC and talks to the local server through `adb reverse`.
Debug builds allow plain `http`, so no HTTPS is needed.

1. Start the server: `server/` with `server/.env.local`, port 3750 (`next dev --port 3750`).
2. Phone: Developer options → USB debugging on; connect by USB; `adb devices` lists it.
3. Forward the ports and run (from `app/`):

```powershell
adb reverse tcp:8081 tcp:8081; adb reverse tcp:3750 tcp:3750
$env:EXPO_PUBLIC_API_BASE = "http://localhost:3750"; npx expo run:android
```

The first run builds the native app with Gradle (10–20 min); later runs only reload JS.

### Without a phone: emulator + fakewallet

Any Android emulator image works (tested: `Medium_Phone_API_36.1`). Install the MWA reference
wallet `fakewallet` (debug APK from the `solana-mobile/mobile-wallet-adapter` v2.1.1 release); it
approves connect and sign requests with a throwaway key. Then the same steps as above, with
`EXPO_PUBLIC_API_BASE=http://localhost:3750` and `adb reverse` for both ports.

Windows: if Gradle stops at `ninja: … Filename longer than 260 characters`, the default CMake
3.22.1 ships an old ninja. Install CMake 4.x from the SDK Manager and point the build at it in
`app/android/local.properties` (generated, git-ignored; forward slashes):
`cmake.dir=C\:/Users/<you>/AppData/Local/Android/Sdk/cmake/4.1.2`.

## B. Standalone test APK, built locally

Release builds block plain `http`, so the server must be on HTTPS (deployed, or a tunnel). The
config plugin `plugins/with-release-signing.js` signs the release build with the owner's release
key when `~/.yieldai-keys/yield-ai-lp-release.properties` exists (see `DAPP_STORE.md`); on any
other machine it falls back to the debug key and Gradle prints a warning — fine for testing,
**never** for the dApp Store. The `EXPO_PUBLIC_*` values come from `app/.env.local` at bundle time.

```powershell
cd app; npx expo prebuild -p android --clean
cd android; $env:NODE_ENV='production'; .\gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

Check the signer before publishing:
`& "$env:ANDROID_HOME\build-tools\<version>\apksigner.bat" verify --print-certs app-release.apk`.

The APK is `app/android/app/build/outputs/apk/release/app-release.apk`; install it with
`adb install -r <path>`. `app/android/` is generated and git-ignored.

## C. EAS cloud builds

`app/eas.json` has three Android APK profiles: `development` (dev client), `preview` (internal
test APK) and `production` (release APK for the README and the dApp Store). One-time setup needs
the owner's Expo account: `npx eas-cli login`, `npx eas-cli init` (writes `extra.eas.projectId`
into `app.json`, which push tokens need), then the variables above with
`npx eas-cli env:create --environment preview` (and `production`). Build with
`npx eas-cli build -p android --profile preview`.

## Push notifications

Expo push on Android needs the EAS project id and FCM credentials (a Firebase project's
`google-services.json`, uploaded with `npx eas-cli credentials`). Without them the app runs, but
the Alerts screen cannot register a push token. Everything else works without push.
