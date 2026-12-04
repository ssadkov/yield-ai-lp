/** Writes fixtures/server-tx-*.json for the app's tests. Run: DUMP=1 npx vitest run test/dump-tx-fixtures.test.ts */
import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { body, makeHarness } from "./helpers";
import { REC } from "./recorded";
import { POST as claim } from "@/app/api/v1/tx/claim/route";
import { POST as open } from "@/app/api/v1/tx/open/route";
import { POST as rebalance } from "@/app/api/v1/tx/rebalance/route";

const run = process.env.DUMP === "1" ? it : it.skip;
run("dump", async () => {
  makeHarness({ FEE_RECIPIENT: REC.feeRecipient });
  const p = (b: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(b) });
  const out = {
    note: "Built by server/test/dump-tx-fixtures.test.ts from the recorded mainnet RPC fixture. Unsigned; never sent.",
    rec: REC,
    claim: await body(await claim(p({ owner: REC.owner, positionMint: REC.positionMint }))),
    open: await body(await open(p({ owner: REC.owner, pool: REC.pool, positionMint: REC.newMint, tickLower: REC.tickLower, tickUpper: REC.tickUpper, tokenMaxA: "100000", tokenMaxB: "50000000" }))),
    rebalance: await body(await rebalance(p({ owner: REC.owner, positionMint: REC.positionMint, newPositionMint: REC.newMint }))),
  };
  writeFileSync(new URL("../../fixtures/server-tx-responses.json", import.meta.url), JSON.stringify(out, null, 1));
});
