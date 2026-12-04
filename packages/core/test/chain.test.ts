import { describe, expect, it } from "vitest";
import { base58Decode, base58Encode, decodeMint, decodeWhirlpool, isSolanaAddress, SolanaReader, WHIRLPOOL_PROGRAM_ID } from "../src/index.js";
import { CBBTC, fixture, fixtureAccount, POOL, routeFetch, USDC } from "./fixtures.js";

describe("base58", () => {
  it("round-trips addresses", () => {
    for (const a of [POOL, CBBTC, USDC, "11111111111111111111111111111111"]) {
      expect(base58Encode(base58Decode(a))).toBe(a);
      expect(isSolanaAddress(a)).toBe(true);
    }
    expect(isSolanaAddress("not-an-address")).toBe(false);
    expect(isSolanaAddress("0OIl")).toBe(false);
  });
});

describe("Whirlpool decoder (mainnet account fixture)", () => {
  const acc = fixtureAccount("solana-account-whirlpool-cbbtc-usdc.json");
  const w = decodeWhirlpool(acc.data, POOL);
  it("matches Orca API static fields", () => {
    const orca = fixture<{ data: Record<string, unknown> }>("orca-pool-cbbtc-usdc.json").data;
    expect(acc.owner).toBe(WHIRLPOOL_PROGRAM_ID);
    expect(w.tokenMintA).toBe(CBBTC);
    expect(w.tokenMintB).toBe(USDC);
    expect(w.tickSpacing).toBe(4);
    expect(w.feeRateRaw).toBe(400);
    expect(w.feeRate).toBeCloseTo(0.0004, 12);
    expect(w.tokenVaultA).toBe(orca.tokenVaultA);
    expect(w.tokenVaultB).toBe(orca.tokenVaultB);
    expect(w.whirlpoolsConfig).toBe(orca.whirlpoolsConfig);
    expect(w.rewardMints).toEqual([]);
    expect(w.sqrtPrice > 0n).toBe(true);
    expect(w.liquidity > 0n).toBe(true);
  });
  it("decodes the SOL/USDC pool too", () => {
    const sol = decodeWhirlpool(fixtureAccount("solana-account-whirlpool-sol-usdc.json").data, "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE");
    expect(sol.tokenMintA).toBe("So11111111111111111111111111111111111111112");
    expect(sol.tokenMintB).toBe(USDC);
  });
  it("rejects short data", () => {
    expect(() => decodeWhirlpool(new Uint8Array(100), POOL)).toThrow();
  });
});

describe("mint decoder", () => {
  it("cbBTC (SPL Token): 8 decimals", () => {
    const a = fixtureAccount("solana-account-mint-cbbtc.json");
    const m = decodeMint(a.data, CBBTC, a.owner);
    expect(m.decimals).toBe(8);
    expect(m.isToken2022).toBe(false);
    expect(m.extensions.types).toEqual([]);
  });
  it("USDC: 6 decimals, mint and freeze authority present", () => {
    const a = fixtureAccount("solana-account-mint-usdc.json");
    const m = decodeMint(a.data, USDC, a.owner);
    expect(m.decimals).toBe(6);
    expect(m.mintAuthority).not.toBeNull();
    expect(m.freezeAuthority).not.toBeNull();
  });
  it("PYUSD (Token-2022): parses extensions incl. transfer fee config and hook", () => {
    const a = fixtureAccount("solana-account-mint-pyusd-token2022.json");
    const m = decodeMint(a.data, "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", a.owner);
    expect(m.isToken2022).toBe(true);
    expect(m.decimals).toBe(6);
    expect(m.extensions.types).toContain(1);
    expect(m.extensions.types).toContain(14);
    expect(m.extensions.transferFeeBps).toBe(0);
    expect(m.extensions.transferFeeActive).toBe(false);
    expect(m.extensions.transferHookProgram).toBeNull();
  });
  it("rejects non-token owners", () => {
    expect(() => decodeMint(new Uint8Array(82), "x", WHIRLPOOL_PROGRAM_ID)).toThrow();
  });
});

describe("SolanaReader", () => {
  it("reads a Whirlpool via getMultipleAccounts and rejects foreign owners", async () => {
    const acc = fixture<{ result: { value: unknown } }>("solana-account-whirlpool-cbbtc-usdc.json").result.value;
    const { fetch } = routeFetch([["rpc", () => ({ body: { jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value: [acc] } } })]]);
    const r = new SolanaReader("https://rpc.example", fetch);
    const w = await r.getWhirlpool(POOL);
    expect(w.tickSpacing).toBe(4);
    const bad = routeFetch([["rpc", () => ({ body: { result: { value: [{ ...(acc as object), owner: "11111111111111111111111111111111" }] } } })]]);
    await expect(new SolanaReader("https://rpc.example", bad.fetch).getWhirlpool(POOL)).rejects.toThrow(/Whirlpool program/);
    const none = routeFetch([["rpc", () => ({ body: { result: { value: [null] } } })]]);
    await expect(new SolanaReader("https://rpc.example", none.fetch).getWhirlpool(POOL)).rejects.toThrow(/not found/);
  });
});
