/**
 * Seeker extras: Seeker Genesis Token (SGT) detection and the SKR token.
 *
 * The SGT check follows `@solana-mobile/skr-genesis-token` 1.0.1 (`decodeSeekerGenesisTokenMint`,
 * Apache-2.0, Solana Mobile): a Token-2022 mint whose `TokenGroupMember` extension (type 23) points
 * at the SGT group and whose `MetadataPointer` extension (type 18) points at the same address.
 * Re-implemented without @solana/kit so the core stays dependency-free.
 */
import { base58Encode } from "./base58";
import { TOKEN_2022_PROGRAM_ID } from "./accounts";

/** Group (and metadata) address of the Seeker Genesis Token collection (docs.solanamobile.com, 2026-12-05). */
export const SGT_GROUP_ADDRESS = "GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te";
/** SKR, the Solana Mobile ecosystem token: SPL Token, 6 decimals (checked on-chain 2026-12-05). */
export const SKR_MINT = "SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3";

const ACCOUNT_TYPE_OFFSET = 165;
const EXTENSIONS_OFFSET = 166;
const EXT_METADATA_POINTER = 18;
const EXT_TOKEN_GROUP_MEMBER = 23;

export interface SgtInfo {
  group: string;
  memberNumber: bigint;
  metadataAddress: string;
}

/** Returns the SGT fields when `data` (owned by `owner`) is a Seeker Genesis Token mint, else null. */
export function decodeSeekerGenesisTokenMint(data: Uint8Array, owner: string = TOKEN_2022_PROGRAM_ID): SgtInfo | null {
  if (owner !== TOKEN_2022_PROGRAM_ID) return null;
  if (data.length < EXTENSIONS_OFFSET || data[ACCOUNT_TYPE_OFFSET] !== 1) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let group: string | undefined;
  let metadataAddress: string | undefined;
  let memberNumber: bigint | undefined;
  let off = EXTENSIONS_OFFSET;
  while (off + 4 <= data.length) {
    const type = v.getUint16(off, true);
    const len = v.getUint16(off + 2, true);
    const start = off + 4;
    const end = start + len;
    if (type === 0 || end > data.length) break;
    if (type === EXT_METADATA_POINTER && len === 64) metadataAddress = base58Encode(data.subarray(start + 32, start + 64));
    else if (type === EXT_TOKEN_GROUP_MEMBER && len === 72) {
      group = base58Encode(data.subarray(start + 32, start + 64));
      memberNumber = v.getBigUint64(start + 64, true);
    }
    off = end;
  }
  if (group !== SGT_GROUP_ADDRESS || metadataAddress !== SGT_GROUP_ADDRESS || memberNumber === undefined) return null;
  return { group, memberNumber, metadataAddress };
}
