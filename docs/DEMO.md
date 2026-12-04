# Demo script (≤ 3 minutes)

Device: Seeker (or an Android emulator with the Fake Wallet). Server deployed with
`COINGECKO_PLAN=pro`, `FEE_RECIPIENT` set, `CRON_SECRET` set. Use a small real mainnet amount
(e.g. $20) on cbBTC/USDC. Record the screen; narrate briefly.

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Home | Tap **Connect wallet** → approve in the wallet (Seed Vault). | "Positions stay in my wallet. The app talks only to our server; market data is CoinGecko." |
| 0:12 | Home | Show the finder: **Top Orca pools**, then search `SOL`, sort by **Fee APR**. Tap back, open **cbBTC / USDC**. | "Any Orca pool works. CoinGecko ranks them; each row has a pool-guard verdict." |
| 0:30 | Pool | Scroll: on-chain price and fee tier, CoinGecko TVL/volume/fee APR, 7-day candles, safety checks. Point at "Data by CoinGecko". | "Pool state from the chain, market and token safety from CoinGecko." |
| 0:45 | Plan | Amount $20, **Stay in range for 7 d**. Show the band on the chart, daily σ, expected days, fees/day, backtest, the −20 %…+20 % table, the risk lines. | "If cbBTC falls below this, I hold 100 % cbBTC; above, 100 % USDC. Fees are not profit — here is the scenario table." |
| 1:10 | Review & sign | **USDC only** → **Review & sign** → **Prepare**. Show the green check line and transaction sizes. **Sign with wallet** → approve. Wait for **Done**, tap the explorer link. | "The phone verified the transactions: my wallet pays and signs, only Orca and token programs, no hidden transfers." |
| 1:40 | Alerts | Turn alerts on (near edge = last 40 % for the demo). | "The server checks every 5 minutes." |
| 1:50 | (push) | Trigger the cron (`curl -H "Authorization: Bearer $CRON_SECRET" …/api/v1/cron/check-alerts`) so the near-edge push arrives. Tap it. | "Price is near the edge — the push opens the rebalance sheet." |
| 2:05 | Position | Rebalance sheet: **Same width** → **Review rebalance** → show close → swap → open, the Yield AI fee line. Sign. | "Close, swap and reopen around the current price. 10 % of the collected fees go to Yield AI — that pays for my AI." |
| 2:30 | Assistant | **Sign in with wallet** (message, no transaction). Tap "Why did my position leave the range?" Show the cited sources and the action card. | "Answers come from CoinGecko and chain data with sources. It proposes; I sign." |
| 2:50 | About | Fee recipient and maximum share pinned in the app. | "Everything is in the repo." |

Fallbacks: if CoinGecko rate-limits during recording, wait and retry (the UI shows the reason).
If no near-edge condition exists, temporarily set the alert threshold to 0.9 (alerts screen) so
the push fires on the next cron run.
