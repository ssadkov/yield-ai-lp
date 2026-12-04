# Ported reference code (pre-2026-12-01)

Copied unchanged on 2026-12-05 from Yield AI's web app (yieldai.app, private repository), where
it was written before the hackathon window. Kept here for provenance and reuse; do not edit.
New code that adapts it lives in `server/`.

| File | Origin path | What it does |
| --- | --- | --- |
| `whirlpoolActions.ts` | `src/app/api/protocols/orca/_lib/whirlpoolActions.ts` | Unsigned claim (harvest) and close transactions via `@orca-so/whirlpools` |
| `userPositions.route.ts` | `src/app/api/protocols/orca/userPositions/route.ts` | Finds a wallet's Whirlpool position NFTs, decodes positions and pools, values them |
| `pools.route.ts` | `src/app/api/protocols/orca/pools/route.ts` | Lists Orca pools with APR from the Orca API |
| `fetchPoolApr.ts`, `poolApr.ts` | `src/app/api/protocols/orca/_lib/`, `src/lib/services/orca/` | Pool APR from Orca `yieldOverTvl` |

Imports such as `@/app/api/jupiter/_lib` refer to the origin repo and will not resolve here:
`getServerSolanaConnection()` = a `@solana/web3.js` `Connection` on the server RPC URL;
`getSolanaRpcUrl()` = that URL from env.
