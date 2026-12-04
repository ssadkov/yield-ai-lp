/** Public mainnet accounts used by the recorded RPC fixture (read-only, captured 2026-12-05). */
export const REC = {
  /** A wallet holding an in-range cbBTC/USDC position (public on-chain data). */
  owner: "BS4w5VvipvRshWL1U63sLaBwwET9M16CWGxyVhiGxLKB",
  positionMint: "HUwgdF1iumhbxi68hLSGBDk2BnMD1U7BsHK6ZVW7ThRJ",
  pool: "HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM",
  /** Stand-in for a device-generated position mint public key (no private key exists for it here). */
  newMint: "Fe3S9dnTbkZjUnxXr1SCkvRADcSmGsEJYNpe6JjNfVfQ",
  /** Fee recipient stand-in: a public wallet that has cbBTC and USDC ATAs (exercises the transfer branch). */
  feeRecipient: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
  tickLower: 60800,
  tickUpper: 62800,
};
