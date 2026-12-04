import { beforeEach, describe, expect, it } from "vitest";
import { body, makeHarness, type Harness } from "./helpers";
import { REC } from "./recorded";
import { GET as positions } from "@/app/api/v1/positions/route";

let h: Harness;
beforeEach(() => {
  h = makeHarness();
});

describe("GET /api/v1/positions", () => {
  it("lists all Orca positions of a wallet with status, edge proximity, live fees, USD values", async () => {
    const res = await positions(new Request(`http://x?owner=${REC.owner}`));
    expect(res.status).toBe(200);
    const b = await body(res);
    expect(b.count).toBeGreaterThanOrEqual(1);
    const p = b.positions.find((x: any) => x.positionMint === REC.positionMint);
    expect(p).toBeTruthy();
    expect(p.pool).toBe(REC.pool);
    expect(p.label).toBe("cbBTC/USDC");
    expect(["in-range", "below-range", "above-range"]).toContain(p.status);
    expect(typeof p.edge.d).toBe("number");
    expect(p.edge.toLowerPct).toBeLessThan(p.edge.toUpperPct);
    expect(p.fees.live).toBe(true);
    expect(p.fees.feeA + p.fees.feeB).toBeGreaterThan(0);
    expect(p.tokenA.priceUsd).toBeGreaterThan(0);
    expect(p.valueUsd).toBeGreaterThan(0);
    expect(p.riskLine).toMatch(/100 % (cbBTC|USDC)/);
    expect(b.sources.some((s: any) => s.kind === "coingecko")).toBe(true);
  });
  it("empty wallet → empty list; bad owner → 400; RPC down → 502", async () => {
    h.rpc.getTokenAccountsByOwner = () => ({ context: { slot: 1 }, value: [] });
    const b = await body(await positions(new Request(`http://x?owner=${REC.owner}`)));
    expect(b.positions).toEqual([]);
    expect((await positions(new Request("http://x?owner=abc"))).status).toBe(400);
    h.rpc.getTokenAccountsByOwner = () => {
      throw new Error("down");
    };
    h.deps.reader.call = async () => {
      throw new Error("down");
    };
    expect((await positions(new Request(`http://x?owner=${REC.owner}`))).status).toBe(502);
  });
});
