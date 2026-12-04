/** Small in-memory TTL cache. Stores promises so concurrent callers share one upstream call. */
export class TtlCache {
  private readonly map = new Map<string, { until: number; value: Promise<unknown> }>();
  constructor(private readonly now: () => number = () => Date.now(), private readonly maxEntries = 2000) {}

  async memo<T>(key: string, ttlMs: number, fn: () => Promise<T>, keep: (v: T) => boolean = () => true): Promise<T> {
    const hit = this.map.get(key);
    const t = this.now();
    if (hit && hit.until > t) return hit.value as Promise<T>;
    const p = fn();
    this.map.set(key, { until: t + ttlMs, value: p });
    if (this.map.size > this.maxEntries) {
      const first = this.map.keys().next().value;
      if (first !== undefined) this.map.delete(first);
    }
    try {
      const v = await p;
      if (!keep(v)) this.map.delete(key);
      return v;
    } catch (err) {
      this.map.delete(key);
      throw err;
    }
  }

  clear() {
    this.map.clear();
  }
}

export const TTL = {
  pool: 60_000,
  ohlcv: 10 * 60_000,
  token: 30 * 60_000,
  lists: 2 * 60_000,
  prices: 60_000,
} as const;
