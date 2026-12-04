import { describe, expect, it } from "vitest";
import { base58Decode, SGT_GROUP_ADDRESS, TOKEN_2022_PROGRAM_ID } from "@yield-ai-lp/core";
import { body, makeHarness, OWNER } from "./helpers";
import { GET as seeker } from "@/app/api/v1/seeker/route";

const SGT_MINT = "Fe3S9dnTbkZjUnxXr1SCkvRADcSmGsEJYNpe6JjNfVfQ";
function sgtBytes(): string {
  const d = new Uint8Array(166 + 68 + 76);
  const v = new DataView(d.buffer);
  d[165] = 1;
  v.setUint16(166, 18, true); v.setUint16(168, 64, true); d.set(base58Decode(SGT_GROUP_ADDRESS), 170 + 32);
  v.setUint16(234, 23, true); v.setUint16(236, 72, true); d.set(base58Decode(SGT_GROUP_ADDRESS), 238 + 32); v.setBigUint64(238 + 64, 7n, true);
  return Buffer.from(d).toString("base64");
}

describe("GET /api/v1/seeker", () => {
  it("finds a Seeker Genesis Token among the wallet's Token-2022 NFTs (synthetic mint)", async () => {
    const h = makeHarness();
    h.rpc.getTokenAccountsByOwner = (p: any[]) =>
      p[1].programId === TOKEN_2022_PROGRAM_ID
        ? { value: [{ pubkey: "acc", account: { data: { parsed: { info: { mint: SGT_MINT, tokenAmount: { amount: "1", decimals: 0 } } } } } }] }
        : { value: [] };
    h.accounts[SGT_MINT] = { owner: TOKEN_2022_PROGRAM_ID, data: [sgtBytes(), "base64"], lamports: 1, executable: false };
    const b = await body(await seeker(new Request(`http://x?owner=${OWNER}`)));
    expect(b.genesisToken).toEqual({ holds: true, mint: SGT_MINT, memberNumber: "7" });
    expect(b.skr.mint).toBe("SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3");
  });
  it("no SGT → holds false; bad owner → 400", async () => {
    const h = makeHarness();
    h.rpc.getTokenAccountsByOwner = () => ({ value: [] });
    expect((await body(await seeker(new Request(`http://x?owner=${OWNER}`)))).genesisToken.holds).toBe(false);
    expect((await seeker(new Request("http://x?owner=nope"))).status).toBe(400);
  });
});
