import {
  address,
  createSolanaRpcFromTransport,
  getAddressEncoder,
  getProgramDerivedAddress,
  type Address,
  type RpcTransport,
  type TransactionSigner,
} from "@solana/kit";
import { parseJsonWithBigInts, stringifyJsonWithBigInts } from "@solana/rpc-spec-types";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, WHIRLPOOL_PROGRAM_ID } from "@yield-ai-lp/core";
import type { Deps } from "./deps";

/** Kit RPC over deps.fetch, so tests can record/replay every call. */
export function kitTransport(url: string, fetchFn: typeof fetch): RpcTransport {
  return (async ({ payload, signal }: { payload: unknown; signal?: AbortSignal }) => {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: stringifyJsonWithBigInts(payload),
      signal,
    });
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
    return parseJsonWithBigInts(await res.text());
  }) as RpcTransport;
}

export function kitRpc(deps: Deps) {
  return createSolanaRpcFromTransport(kitTransport(deps.env.rpcUrl, deps.fetch));
}
export type KitRpc = ReturnType<typeof kitRpc>;

/**
 * A signer that only carries the owner's address. The server builds instructions with it and can
 * never sign: the user's wallet is the only signer (SPEC §6, §7).
 */
export function addressOnlySigner(owner: string): TransactionSigner {
  return {
    address: address(owner),
    signTransactions: async () => {
      throw new Error("Server cannot sign transactions");
    },
  } as unknown as TransactionSigner;
}

export async function positionPda(positionMint: string): Promise<Address> {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(WHIRLPOOL_PROGRAM_ID),
    seeds: ["position", getAddressEncoder().encode(address(positionMint))],
  });
  return pda;
}

export interface WalletNft {
  mint: string;
  tokenAccount: string;
  tokenProgram: string;
}

/** All 1-of-1, 0-decimal token accounts of a wallet across SPL Token and Token-2022 (position NFT candidates). */
export async function walletNfts(deps: Deps, owner: string): Promise<WalletNft[]> {
  const out: WalletNft[] = [];
  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    const r = await deps.reader.call<{ value: Array<{ pubkey: string; account: { data: { parsed?: { info?: Record<string, any> } } } }> }>(
      "getTokenAccountsByOwner",
      [owner, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }]
    );
    for (const item of r.value) {
      const info = item.account.data?.parsed?.info;
      const amt = info?.tokenAmount;
      if (typeof info?.mint !== "string" || amt?.amount !== "1" || Number(amt?.decimals) !== 0) continue;
      out.push({ mint: info.mint, tokenAccount: item.pubkey, tokenProgram: programId });
    }
  }
  return out;
}
