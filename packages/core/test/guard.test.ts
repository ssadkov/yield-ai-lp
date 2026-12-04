import { describe, expect, it } from "vitest";
import { decodeMint, parseTokenInfo, poolGuard, tokenSafety } from "../src/index.js";
import { CBBTC, fixture, fixtureAccount, USDC } from "./fixtures.js";

const info = parseTokenInfo(fixture("coingecko-onchain-token-info-cbbtc.json"));

describe("token safety", () => {
  it("cbBTC: renounced authorities per CoinGecko, Analyst note for top holders", () => {
    const s = tokenSafety({ mint: CBBTC, info, topHolders: "needs-plan" });
    expect(s.checks.find((c) => c.id === "mint-authority")!.level).toBe("pass");
    expect(s.checks.find((c) => c.id === "top-holders")!.text).toMatch(/Analyst/);
    expect(s.verdict).toBe("ok");
  });
  it("USDC on-chain: freeze authority → warn, explained", () => {
    const a = fixtureAccount("solana-account-mint-usdc.json");
    const s = tokenSafety({ mint: USDC, symbol: "USDC", onchain: decodeMint(a.data, USDC, a.owner) });
    expect(s.verdict).toBe("warn");
    expect(s.checks.find((c) => c.id === "freeze-authority")!.text).toMatch(/stablecoins/);
  });
  it("Token-2022 with inactive fee/hook = warn; active fee = block", () => {
    const a = fixtureAccount("solana-account-mint-pyusd-token2022.json");
    const m = decodeMint(a.data, "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", a.owner);
    const s = tokenSafety({ mint: m.address, symbol: "PYUSD", onchain: m });
    expect(s.verdict).toBe("warn");
    const active = { ...m, extensions: { ...m.extensions, transferFeeBps: 100, transferFeeActive: true } };
    expect(tokenSafety({ mint: m.address, onchain: active }).verdict).toBe("blocked");
    const hook = { ...m, extensions: { ...m.extensions, transferHookProgram: CBBTC } };
    expect(tokenSafety({ mint: m.address, onchain: hook }).verdict).toBe("blocked");
  });
  it("honeypot → blocked", () => {
    expect(tokenSafety({ mint: "x", info: { ...info, isHoneypot: "yes" } }).verdict).toBe("blocked");
  });
});

describe("pool guard", () => {
  const ok = tokenSafety({ mint: CBBTC, info });
  it("passes a liquid Orca pool", () => {
    const g = poolGuard({ ownedByWhirlpoolProgram: true, tvlUsd: 2_866_871, volume24hUsd: 30_380_271, poolCreatedAt: "2026-05-01T00:00:05Z", tokens: [ok], now: new Date("2026-12-05T00:00:00Z") });
    expect(g.verdict).toBe("ok");
  });
  it("blocks non-Whirlpool, low TVL, low volume; warns on a new pool", () => {
    expect(poolGuard({ ownedByWhirlpoolProgram: false, tvlUsd: 1e7, volume24hUsd: 1e7, tokens: [] }).verdict).toBe("blocked");
    expect(poolGuard({ ownedByWhirlpoolProgram: true, tvlUsd: 49_999, volume24hUsd: 1e7, tokens: [] }).verdict).toBe("blocked");
    expect(poolGuard({ ownedByWhirlpoolProgram: true, tvlUsd: 1e7, volume24hUsd: 9_999, tokens: [] }).verdict).toBe("blocked");
    expect(poolGuard({ ownedByWhirlpoolProgram: true, tvlUsd: 1e7, volume24hUsd: 1e7, poolCreatedAt: "2026-12-04T00:00:00Z", tokens: [], now: new Date("2026-12-05T00:00:00Z") }).verdict).toBe("warn");
    expect(poolGuard({ ownedByWhirlpoolProgram: true, tvlUsd: 100, volume24hUsd: 100, tokens: [], minTvlUsd: 50, minVolume24hUsd: 50 }).verdict).toBe("ok");
  });
  it("token block propagates", () => {
    const blocked = tokenSafety({ mint: "x", info: { ...info, isHoneypot: "yes" } });
    expect(poolGuard({ ownedByWhirlpoolProgram: true, tvlUsd: 1e7, volume24hUsd: 1e7, tokens: [blocked] }).verdict).toBe("blocked");
  });
});
