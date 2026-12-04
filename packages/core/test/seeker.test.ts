import { describe, expect, it } from "vitest";
import { base58Decode, decodeSeekerGenesisTokenMint, SGT_GROUP_ADDRESS, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../src/index";
import { fixtureAccount } from "./fixtures";

/** Synthetic SGT mint bytes laid out like Token-2022 (no real SGT fixture captured). */
function synthetic(group = SGT_GROUP_ADDRESS, meta = SGT_GROUP_ADDRESS, member = 42n): Uint8Array {
  const d = new Uint8Array(166 + 4 + 64 + 4 + 72);
  const v = new DataView(d.buffer);
  d[165] = 1;
  let o = 166;
  v.setUint16(o, 18, true); v.setUint16(o + 2, 64, true); d.set(base58Decode(meta), o + 4 + 32); o += 68;
  v.setUint16(o, 23, true); v.setUint16(o + 2, 72, true); d.set(base58Decode(group), o + 4 + 32); v.setBigUint64(o + 4 + 64, member, true);
  return d;
}

describe("Seeker Genesis Token check", () => {
  it("accepts a mint in the SGT group with the SGT metadata pointer", () => {
    expect(decodeSeekerGenesisTokenMint(synthetic())?.memberNumber).toBe(42n);
  });
  it("rejects other groups, other metadata, SPL Token owner, and a real non-SGT Token-2022 mint", () => {
    const other = "11111111111111111111111111111112";
    expect(decodeSeekerGenesisTokenMint(synthetic(other))).toBeNull();
    expect(decodeSeekerGenesisTokenMint(synthetic(SGT_GROUP_ADDRESS, other))).toBeNull();
    expect(decodeSeekerGenesisTokenMint(synthetic(), TOKEN_PROGRAM_ID)).toBeNull();
    const pyusd = fixtureAccount("solana-account-mint-pyusd-token2022.json");
    expect(pyusd.owner).toBe(TOKEN_2022_PROGRAM_ID);
    expect(decodeSeekerGenesisTokenMint(pyusd.data, pyusd.owner)).toBeNull();
    expect(decodeSeekerGenesisTokenMint(new Uint8Array(82))).toBeNull();
  });
});
