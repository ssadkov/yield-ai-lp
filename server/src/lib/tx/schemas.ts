import { z } from "zod";
import { isSolanaAddress } from "@yield-ai-lp/core";
import { HttpError } from "../http";

const addr = z.string().refine(isSolanaAddress, "invalid address");
const raw = z.string().regex(/^\d{1,20}$/, "raw amount as an integer string").refine((s) => BigInt(s) <= 18446744073709551615n, "amount exceeds u64");
const slippage = z.number().int().min(0).max(1000).default(50);
const tick = z.number().int().min(-443636).max(443636);

export const ClaimBody = z.object({ owner: addr, positionMint: addr }).strict();
export const CloseBody = z.object({ owner: addr, positionMint: addr, slippageBps: slippage }).strict();
export const OpenBody = z
  .object({
    owner: addr,
    pool: addr,
    positionMint: addr,
    tickLower: tick,
    tickUpper: tick,
    tokenMaxA: raw.default("0"),
    tokenMaxB: raw.default("0"),
    singleToken: z.enum(["A", "B"]).optional(),
    slippageBps: slippage,
  })
  .strict()
  .refine((v) => v.tickLower < v.tickUpper, "tickLower must be below tickUpper")
  .refine((v) => BigInt(v.tokenMaxA) > 0n || BigInt(v.tokenMaxB) > 0n, "deposit something");
export const RebalanceBody = z
  .object({
    owner: addr,
    positionMint: addr,
    newPositionMint: addr,
    tickLower: tick.optional(),
    tickUpper: tick.optional(),
    widthPct: z.number().finite().min(0.1).max(500).optional(),
    slippageBps: slippage,
  })
  .strict()
  .refine((v) => (v.tickLower === undefined) === (v.tickUpper === undefined), "give both ticks or neither")
  .refine((v) => !(v.widthPct !== undefined && v.tickLower !== undefined), "give widthPct or ticks, not both");

export async function readBody<T extends z.ZodTypeAny>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > 10_000) throw new HttpError(413, "Body too large");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Body must be JSON");
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new HttpError(400, "Invalid input", { issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
  return r.data;
}
