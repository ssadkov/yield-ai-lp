export type RangeStatus = "in-range" | "below-range" | "above-range";

export interface EdgeProximity {
  status: RangeStatus;
  /** d = min(ln(p/lower), ln(upper/p)) / w; 1 = centre, 0 = at an edge, < 0 = outside. */
  d: number;
  nearEdge: boolean;
  nearestEdge: "lower" | "upper";
  /** Price move needed to reach each edge, in % of the current price (negative = down). */
  toLowerPct: number;
  toUpperPct: number;
}

export function edgeProximity(
  price: number,
  lower: number,
  upper: number,
  nearEdgeThreshold = 0.25
): EdgeProximity {
  if (!(price > 0) || !(lower > 0) || !(upper > lower)) throw new Error("invalid range");
  const w = Math.log(upper / lower) / 2;
  const dl = Math.log(price / lower);
  const du = Math.log(upper / price);
  const d = Math.min(dl, du) / w;
  const status: RangeStatus = price < lower ? "below-range" : price > upper ? "above-range" : "in-range";
  return {
    status,
    d,
    nearEdge: status === "in-range" && d < nearEdgeThreshold,
    nearestEdge: dl <= du ? "lower" : "upper",
    toLowerPct: (lower / price - 1) * 100,
    toUpperPct: (upper / price - 1) * 100,
  };
}
