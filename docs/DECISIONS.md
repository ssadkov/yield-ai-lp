# Decisions

One entry per decision: date, decision, why, how to revert. Owner decisions are marked (owner).

- 2026-12-05 (owner) — Separate app from the Yield AI savings app; Seeker Mobile Apps track;
  first pool cbBTC/USDC on Orca; positions in the user's wallet (not in the Yield AI Safe); manual
  rebalance from a push notification, no automation; server code lives in this public repo.
- 2026-12-05 (owner) — Any Orca Whirlpool pool is supported; cbBTC/USDC is only the default and
  the demo. CoinGecko is the primary data layer (market data, history, token data); current
  pool state comes from the chain; the Orca API is an optional cross-check.
- 2026-12-05 (owner) — Yield AI takes a share of the collected trading fees on claim / close /
  rebalance, in the same transaction (SPEC §8). The fee funds the AI assistant (SPEC §9).
  **Rate: 10 % (`FEE_BPS=1000`), set by the owner 2026-12-05.** The fee is active only when both
  `FEE_BPS > 0` and `FEE_RECIPIENT` are set; recipient chosen by the owner 2026-12-08: `4HfKpcmwZoF2u1ZVmHBJ6496y8VjNZGTHpJQTLQZ2E4B` (system wallet with USDC and cbBTC token accounts; set on Vercel production and pinned in the app as `EXPO_PUBLIC_FEE_RECIPIENT`).
- 2026-12-05 (owner) — Add the AI assistant by reusing the Yield AI private advisor
  (github.com/ssadkov/yield-ai-agent).
- 2026-12-05 — **App scaffold via local template path.** `npx solana-mobile@0.6.0 create` runs
  non-interactively (`create app --template <path> --skip-git --skip-install --pm npm`), but its
  GitHub tarball download returned 403 in the cloud sandbox. The official
  `github.com/solana-mobile/templates` repo was git-cloned (commit `44efac78`) and
  `mobile/expo-kit-minimal` passed as a local template path; the CLI's init step ran normally.
  First app commit = that output unmodified (+ the template's own `.gitignore`, which the CLI
  dropped). Revert: re-run the CLI with `--template expo-kit-minimal` on a machine with GitHub API
  access and diff.
- 2026-12-05 — **Vitest 3.2 at the root, not 4.x.** npm 10.9 crashes (`edgesOut` of null) resolving
  vitest 4 peers in this workspace. The app keeps its own template toolchain. Revert: bump when
  npm is fixed.
- 2026-12-05 — **CoinGecko endpoints verified against docs.coingecko.com** (research pass, pages in
  the session scratchpad). Corrections to SPEC §4.1: mint → coin id lookup is
  `/coins/solana/contract/{mint}` (asset platform id, not coin id); GeckoTerminal token info
  already returns `coingecko_coin_id`, so the contract lookup is only a fallback. Confirmed
  Analyst-only: `pools/megafilter` and `tokens/{mint}/top_holders` (keyless top_holders returned
  401 on 2026-12-05 22:04 UTC). Limits: `token_price` 30 mints/call (Demo) vs 100 (Analyst);
  `pools/multi` 30 vs 50; OHLCV `limit` ≤ 1000, `aggregate` hour 1/4/12, minute 1/5/15;
  `currency=token` gives prices in the other pool token. Keyless `simple/price` uses
  `https://api.coingecko.com/api/v3` without a key. Attribution wording per the CoinGecko brand
  guide: "Data by CoinGecko" linking to coingecko.com/en/api, shown next to the data.
- 2026-12-05 — **Token-2022 extensions in the pool guard.** A transfer-fee extension with a
  non-zero fee or a transfer hook with a program set = blocked (SPEC §4.3). The extension present
  but inactive (0 % fee, no hook program — e.g. PYUSD) = warning ("the issuer can turn it on"),
  because blocking every such stablecoin would block major pools. Revert: treat presence as block
  in `packages/core/src/guard.ts`.
- 2026-12-05 — **Freeze/mint authority comes from the on-chain mint when available**, CoinGecko
  token info otherwise. Both are shown with their source. Issuer-backed tokens in the peg map get
  an explanation ("normal for regulated stablecoins") but still a warning.
- 2026-12-05 — **Backtest = two strategies.** "Static" opens today's width at the first candle and
  never moves; "re-centre" re-opens the same width at the close of each hour that ends outside
  the range (swap costs ignored, stated in assumptions). Today's liquidity share is used for all
  hours. SPEC §5 asked for in-range share, fees, end value vs hold and rebalance count — both
  strategies report all four.
- 2026-12-05 — **Position mint keypair is generated on the device, not by the server.** Orca's
  open-position instruction needs the new position mint as a signer, and the SDK
  (`@orca-so/whirlpools` 8) generates that keypair internally. The server calls the SDK and then
  rebinds the SDK's mint, its position PDA and the owner's position ATA to the public key the app
  sent (`positionMint` in `/tx/open`, `newPositionMint` in `/tx/rebalance`); instruction data
  holds no addresses, and a test asserts no SDK-generated address remains. The app keeps the
  secret key in memory, signs with it, then the wallet signs. SPEC §7 "user is the only signer"
  therefore reads "the user's wallet plus a one-time mint key created on the same device"; the
  app's check allows exactly that one extra signer. Revert: server partial-signs with an ephemeral
  key (rejected — the server would hold key material).
- 2026-12-05 — **wSOL via the user's ATA** (`setNativeMintWrappingStrategy("ata")`): the SDK
  default ("keypair") adds another signer. Fee transfers are inserted right after the last Orca
  instruction, before any token-account cleanup, so a temporary wSOL account still holds the
  collected fees when the share is transferred.
- 2026-12-05 — **Transactions are v0 without lookup tables**; one compute-budget limit + price
  (`PRIORITY_FEE_MICROLAMPORTS`, default 20 000). Swap + open is packed into one tx when it fits
  1232 bytes (cbBTC/USDC with existing ATAs: 1227 bytes), otherwise two ordered txs. Opens use
  Orca's `ByTokenAmounts` increase (liquidity computed on-chain from max amounts), so slight price
  moves do not fail the tx; rebalance deposits the *minimum* amounts from the close quote and the
  swap's minimum out, so the open never asks for more than the wallet will hold.
- 2026-12-05 — **Recorded mainnet RPC fixture for tx tests.** `server/test/record.rpc.test.ts`
  (run with `RECORD=1`) runs the real builders read-only against public mainnet RPC for a public
  wallet holding an in-range cbBTC/USDC position and stores every request/response in
  `fixtures/solana-rpc-recording.json`; tests replay it. Nothing is signed or sent.
- 2026-12-05 — **Core uses extensionless relative imports** so Next.js (Turbopack) can transpile
  the workspace package; `moduleResolution: Bundler` allows it.
- 2026-12-05 — **Telemetry off**: server scripts set `NEXT_TELEMETRY_DISABLED=1` (CLAUDE.md rule 5).
- 2026-12-05 — **Alerts server side.** Subscriptions are keyed by (owner, Expo push token);
  unsubscribe needs the same push token, which only that device knows. Subscribing does not
  prove wallet ownership — it only reveals public on-chain position data to the subscriber's own
  device; a signMessage proof can be added with the AI-credits sign-in. Out-of-range /
  back-in-range fire on status transitions; near-edge, volatility spike (last-24 h σ ≥ 2× the
  30-day σ, CoinGecko hourly), fee-volume drop (h6×4/h24 < 0.5) and peg (> 0.5 %) on a
  60-minute cooldown per (subject, kind). Quiet hours suppress everything except out-of-range.
  `vercel.json` schedules the cron every 5 min — note that Vercel Hobby only allows daily crons;
  a 5-minute schedule needs Vercel Pro or an external scheduler calling the endpoint with the
  bearer secret. Not deployed.
- 2026-12-05 — **App structure.** Expo Router screens on top of the template's Seeker Connect
  wallet provider (MWA), extended with sign-only `signTransactions` so signed bytes are journaled
  (AsyncStorage) before the app sends them itself to `EXPO_PUBLIC_SOLANA_RPC_URL` and polls for
  confirmation; an unresolved journal entry blocks new actions. The SPEC §7 check runs on the
  phone with `packages/core/src/tx/inspect.ts` (dependency-free; Metro watches
  `packages/core/src`). The fee cap is `collectedRaw × EXPO_PUBLIC_FEE_BPS_MAX / 10 000`, where
  `collectedRaw` is the quote the review screen shows the user; the recipient ATA is derived on the
  phone from the pinned `EXPO_PUBLIC_FEE_RECIPIENT`. No pinned recipient → any fee transfer is
  refused. Charts are drawn with plain Views (no native chart dependency). Mainnet is the default
  cluster (Orca positions live there); devnet stays for wallet testing. The template's
  `reset-project` script and its tests are kept but excluded (they assume an unmodified template
  and would wipe the app). Rebalance width is chosen on the phone, ticks are snapped on the server
  (`widthPct` in `/tx/rebalance`).
- 2026-12-05 — **Seeker extras.** SGT detection re-implements the check of the official
  `@solana-mobile/skr-genesis-token` 1.0.1 (Apache-2.0): Token-2022 mint with a TokenGroupMember
  extension in group `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te` and a MetadataPointer to the
  same address (address from docs.solanamobile.com). No real SGT mint was captured, so tests use
  synthetic bytes plus a real non-SGT Token-2022 mint. SKR mint `SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3`
  (docs.solanamobile.com; owner and 6 decimals checked on-chain). Shown as a badge + SKR price
  (CoinGecko onchain token price) on Home.
- 2026-12-05 — **Redirect protection in the phone-side check (SPEC §7 "pool and position
  match").** Found in self-review: Orca collect/withdraw/swap instructions name their destination
  token accounts, so a compromised server could pay the user's tokens to someone else inside an
  instruction the user signs. The app now reads the pool account itself (vaults), derives the
  oracle and position token accounts, and asks its own RPC for the owner program of every other
  writable account in Orca instructions: allowed only if it is the user's, a vault, a position
  account, owned by the Whirlpool program, or does not exist; anything else (e.g. another
  wallet's token account) blocks signing, and an RPC failure blocks rather than skips. Token
  instructions are limited to transfer / transferChecked / closeAccount / syncNative.
- 2026-12-05 — **Phone-side check hardened after review of the night build (SPEC §7, §8).**
  (1) Orca instructions are allowlisted by discriminator (`ORCA_ALLOWED_IX` in
  `packages/core/src/tx/inspect.ts`, checked against `@orca-so/whirlpools-client` in
  `server/test/tx-allowlist.test.ts`); `lock_position` (permanent), `transfer_locked_position`,
  `reset_position_range` and admin instructions are refused even on the user's own position.
  (2) Compute budget: only one SetComputeUnitLimit (≤ 1.4M) and one SetComputeUnitPrice
  (≤ 5,000,000 µlamports) per transaction, so a server cannot burn the user's SOL as priority fee.
  (3) The Yield AI fee cap no longer comes from the server's `summary.collectedRaw`: the phone reads
  the position, the pool and both tick arrays from its own RPC and computes the uncollected fees
  itself (`packages/core/src/chain/fees.ts`, equal to Orca's quote on recorded mainnet data), cap =
  that × FEE_BPS_MAX + 2 % margin for RPC lag (at 10 %: at most 0.2 % of the claimed fees). No RPC →
  no fee transfer allowed. Fee totals are counted per mint, not per recipient account.
  Why: a compromised server could otherwise lock a position forever, overcharge the fee, or drain
  SOL via priority fees. Revert: the commit that adds this entry.
