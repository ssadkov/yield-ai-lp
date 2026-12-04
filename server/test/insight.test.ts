import { describe, expect, it } from "vitest";
import { body, makeHarness, params } from "./helpers";
import { REC } from "./recorded";
import { GET as insight } from "@/app/api/v1/positions/[mint]/insight/route";

describe("GET /api/v1/positions/{mint}/insight", () => {
  it("why it moved (CoinGecko) + 24 h range health", async () => {
    makeHarness();
    const res = await insight(new Request(`http://x?owner=${REC.owner}`), params({ mint: REC.positionMint }));
    expect(res.status).toBe(200);
    const b = await body(res);
    expect(b.moved.text).toMatch(/cbBTC\/USDC .* in 24 h; bitcoin/);
    expect(b.moved.coin.id).toBe("bitcoin");
    expect(b.moved.largeTrades.length).toBeGreaterThan(0);
    expect(b.health.hours).toBe(24);
    expect(b.health.inRangeShare).toBeGreaterThanOrEqual(0);
    expect(b.health.feesEst24hUsd).toBeLessThanOrEqual(b.health.projection24hUsd + 1e-9);
  });
  it("404 for a position the wallet does not hold", async () => {
    makeHarness();
    expect((await insight(new Request(`http://x?owner=${REC.owner}`), params({ mint: REC.newMint }))).status).toBe(404);
  });
});
