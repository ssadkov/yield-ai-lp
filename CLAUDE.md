# CLAUDE.md — working rules for agents in this repo

Read `docs/SPEC.md` (what and why), then `docs/TASKS.md` (order of work), then the tail of
`docs/PROGRESS.md` (where the last session stopped). Code and docs are in English.

## Rules

1. **Never commit secrets.** No API keys, RPC URLs with keys, private keys, seed phrases, push
   credentials. Only `.env.example` with placeholder values. `git diff --cached` before every
   commit and look for anything key-like.
2. **The CoinGecko key never reaches the app bundle.** The app talks only to `server/`.
3. **No signing, no sending, no deployment** from an agent session. Transactions are built and
   tested, never broadcast. Do not create cloud resources.
4. **No invented data.** If an API is unreachable, use `fixtures/` and label the output as fixture
   data. Never hard-code a number that pretends to be live.
5. **No telemetry, no analytics.** The only Yield AI fee is the one in SPEC §8, exactly as
   specified there (rate from `FEE_BPS`, never hard-coded; recipient pinned in the app).
6. **Do not edit `reference/`** — it is ported code kept for provenance. Copy from it into
   `server/` and adapt there.
7. **Small commits, push often.** One task or sub-task per commit, message says what changed and
   how it was verified. Push after every commit so nothing is lost if the session ends.
8. **Decide, record, continue.** When something is ambiguous, pick the option that best fits
   SPEC, write one entry in `docs/DECISIONS.md` (date, decision, why, how to revert), and keep
   going. Do not stop to ask.
9. **Verify before marking done.** Typecheck + tests for code; for things that cannot be verified
   here (APK build, device wallet flow, live push), mark `[~]` and say exactly what is unverified.
10. **Progress log.** After each task append to `docs/PROGRESS.md`: time (UTC), task, result,
    how verified, open issues, next step.

## Commands (fill in as they become real)

```bash
npm install            # root, installs workspaces
npm run typecheck
npm test
cd app && npm install && npx tsc --noEmit
```
