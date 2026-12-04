import { decodeSeekerGenesisTokenMint, SKR_MINT, TOKEN_2022_PROGRAM_ID, type Source } from "@yield-ai-lp/core";
import { getDeps } from "@/lib/deps";
import { handle, HttpError, ok } from "@/lib/http";
import { assertAddress, cgPrices } from "@/lib/pool";
import { walletNfts } from "@/lib/solana";

export const dynamic = "force-dynamic";

/** Seeker extras: does the wallet hold a Seeker Genesis Token (on-chain), and SKR's price (CoinGecko). */
export async function GET(req: Request) {
  return handle(async () => {
    const deps = getDeps();
    const owner = assertAddress(new URL(req.url).searchParams.get("owner"), "owner");
    let genesis: { holds: boolean; mint: string | null; memberNumber: string | null } = { holds: false, mint: null, memberNumber: null };
    try {
      const nfts = (await walletNfts(deps, owner)).filter((n) => n.tokenProgram === TOKEN_2022_PROGRAM_ID);
      const accs = nfts.length ? await deps.reader.getAccounts(nfts.map((n) => n.mint)) : [];
      for (const [i, a] of accs.entries()) {
        const sgt = a ? decodeSeekerGenesisTokenMint(a.data, a.owner) : null;
        if (sgt) {
          genesis = { holds: true, mint: nfts[i]!.mint, memberNumber: sgt.memberNumber.toString() };
          break;
        }
      }
    } catch {
      throw new HttpError(502, "Solana RPC unavailable");
    }
    const p = await cgPrices(deps, [SKR_MINT]);
    const sources: Source[] = [{ kind: "onchain", label: "Wallet Token-2022 mints (Seeker Genesis Token group membership)", ref: owner, asOf: deps.now().toISOString() }, p.source];
    return ok({ owner, genesisToken: genesis, skr: { mint: SKR_MINT, priceUsd: p.ok ? p.data[SKR_MINT] ?? null : null } }, sources, deps.now());
  });
}
