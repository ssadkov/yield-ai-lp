# Demo script (≤ 3 minutes)

Device: Solana Seeker running against **https://yield-ai-lp.vercel.app** (`COINGECKO_PLAN=pro`,
`FEE_RECIPIENT` set, `FEE_BPS=1000`, Solana mainnet).

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Home & All pools | Show the 4 featured pools (**cbBTC/USDC**, **SOL/USDC**, **GLDx/USDC**, **NVDAx/USDC**), tap `$1k → $10k`, show the idle USDC advisor card and **All pools** (`Top` / `Trending`, `Data by CoinGecko`). | "Earn real DeFi yield effortlessly with just USDC, powered by verified CoinGecko on-chain data. Starting with Orca on Solana — compare fee APR and 7-day risk before connecting." |
| 0:21 | Pool overview (`GLDx / USDC`) | Open **GLDx / USDC** (Gold xStock): fee APR, 7-day candles, `Medium price risk`, CoinGecko Analyst token safety (`pool age`, `top-10 holders`, `trust score`, issuer warnings). | "Live on-chain pool state paired with CoinGecko Analyst safety checks so lower price volatility never hides issuer risk." |
| 0:38 | Plan deposit & Review | Enter `$20` **USDC only**, 7-day range from 720 hourly CoinGecko candles, fee estimate and downside table → **Review & sign** (`Checked on this phone`). | "No manual 50/50 split. Before your wallet opens, the phone independently verifies the unsigned Orca instructions." |
| 1:02 | Seed Vault → Opened | Approve in **Seeker Seed Vault** with fingerprint (atomic swap + open in 1 tx) → **Position opened** → **View position**. | "Signed on Solana mainnet with Seed Vault. Atomic swap and open confirm in a single transaction." |
| 1:18 | Position detail | Show `$19.84` value, **`Opening deposit ≈ $19.89`** (decoded from `increase_liquidity` separately from the swap), `Liquidity now`, `Unclaimed fees`, and range bar. | "Transparent entry accounting decoded from chain, separated from pre-deposit swaps." |
| 1:29 | AI advisor (Private) | Tap **Ask AI about this position** → defaults to **Private**, verifies NEAR enclave attestation on device (`Private · Model attestation verified`), calls tools and answers with sources. | "Private by default: hardware enclave attestation verified right on Seeker, answering from CoinGecko and on-chain tools." |
| 1:56 | Action card, Why it moved, Home | Ask to close → AI proposes **Review close** card ("AI proposes, you sign"); show **Why did it move?** (`largest recent trade` · `Data by CoinGecko`) and live position on Home with accruing fees. | "AI proposes verified action cards, Seed Vault always signs. Yield AI takes 10% of collected fees only (`yield-ai-lp:fee:v1`)." |
| 2:11 | Closing slide (Roadmap & Team) | Show Roadmap (`dApp Store` → `CoinGecko AI Alerts` → `Autonomous Orca Vaults`) and Builder/GTM (`Superteam KZ`, `$1M+ TVL`, `Seeker Native`, `YouTube Reach`). | "Launching bounded AI agents with strict limits — v1 smart contract already on testnet for automated rebalancing and claiming, backed by hundreds of existing users." |
