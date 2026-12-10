import type { Candle } from "../types";
import type { OhlcvSeries, PoolMarket, TokenInfo, TopHolder, Trade, SimplePrice, CoinByContract } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/** "solana_<address>" → "<address>" */
export function stripNetwork(id: unknown): string {
  const s = String(id ?? "");
  const i = s.indexOf("_");
  return i >= 0 ? s.slice(i + 1) : s;
}

function pickNums(o: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(o)) return out;
  for (const [k, v] of Object.entries(o)) {
    const n = num(v);
    if (n !== null) out[k] = n;
  }
  return out;
}

function includedMap(included: unknown): Map<string, Obj> {
  const m = new Map<string, Obj>();
  if (!Array.isArray(included)) return m;
  for (const item of included) {
    if (isObj(item) && typeof item.id === "string") m.set(`${item.type}:${item.id}`, item);
  }
  return m;
}

export function parsePool(item: unknown, included?: unknown): PoolMarket {
  if (!isObj(item) || !isObj(item.attributes)) throw new Error("bad pool payload");
  const a = item.attributes;
  const rel = isObj(item.relationships) ? item.relationships : {};
  const relId = (k: string) => {
    const r = rel[k];
    return isObj(r) && isObj(r.data) ? String(r.data.id) : null;
  };
  const inc = includedMap(included);
  const baseId = relId("base_token");
  const quoteId = relId("quote_token");
  const baseTok = baseId ? inc.get(`token:${baseId}`) : undefined;
  const quoteTok = quoteId ? inc.get(`token:${quoteId}`) : undefined;
  const tokAttr = (t?: Obj) => (t && isObj(t.attributes) ? t.attributes : undefined);
  const name = str(a.name) ?? "";
  const [nameBase, nameQuote] = name.split(" / ");
  const tx = isObj(a.transactions) && isObj(a.transactions.h24) ? a.transactions.h24 : undefined;
  return {
    address: str(a.address) ?? stripNetwork(item.id),
    name,
    dexId: relId("dex"),
    baseMint: stripNetwork(baseId),
    quoteMint: stripNetwork(quoteId),
    baseSymbol: str(tokAttr(baseTok)?.symbol) ?? nameBase?.trim(),
    quoteSymbol: str(tokAttr(quoteTok)?.symbol) ?? nameQuote?.trim(),
    baseCoinGeckoId: str(tokAttr(baseTok)?.coingecko_coin_id),
    quoteCoinGeckoId: str(tokAttr(quoteTok)?.coingecko_coin_id),
    baseImageUrl: str(tokAttr(baseTok)?.image_url),
    quoteImageUrl: str(tokAttr(quoteTok)?.image_url),
    basePriceUsd: num(a.base_token_price_usd),
    quotePriceUsd: num(a.quote_token_price_usd),
    basePriceInQuote: num(a.base_token_price_quote_token),
    reserveUsd: num(a.reserve_in_usd),
    volumeUsd: pickNums(a.volume_usd),
    priceChangePct: pickNums(a.price_change_percentage),
    txCount24h: tx ? (num(tx.buys) ?? 0) + (num(tx.sells) ?? 0) : null,
    createdAt: str(a.pool_created_at),
    poolFeePct: num(a.pool_fee_percentage),
  };
}

export function parsePoolResponse(json: unknown): PoolMarket {
  if (!isObj(json)) throw new Error("bad pool response");
  return parsePool(json.data, json.included);
}

export function parsePoolList(json: unknown): PoolMarket[] {
  if (!isObj(json) || !Array.isArray(json.data)) throw new Error("bad pool list response");
  const out: PoolMarket[] = [];
  for (const item of json.data) {
    try {
      out.push(parsePool(item, json.included));
    } catch {
      /* skip malformed row */
    }
  }
  return out;
}

export function parseOhlcv(json: unknown): OhlcvSeries {
  if (!isObj(json) || !isObj(json.data) || !isObj(json.data.attributes)) throw new Error("bad ohlcv response");
  const list = json.data.attributes.ohlcv_list;
  if (!Array.isArray(list)) throw new Error("bad ohlcv list");
  const candles: Candle[] = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [t, o, h, l, c, v] = row.map((x) => num(x));
    if (t === null || c === null || c === undefined) continue;
    candles.push({ t: t!, o: o ?? c, h: h ?? c, l: l ?? c, c, v: v ?? 0 });
  }
  candles.sort((x, y) => x.t - y.t);
  const meta = isObj(json.meta) ? json.meta : {};
  const base = isObj(meta.base) ? meta.base : {};
  const quote = isObj(meta.quote) ? meta.quote : {};
  return {
    candles,
    baseMint: str(base.address) ?? undefined,
    quoteMint: str(quote.address) ?? undefined,
    baseSymbol: str(base.symbol) ?? undefined,
    quoteSymbol: str(quote.symbol) ?? undefined,
  };
}

export function parseTrades(json: unknown): Trade[] {
  if (!isObj(json) || !Array.isArray(json.data)) throw new Error("bad trades response");
  return json.data.flatMap((item) => {
    if (!isObj(item) || !isObj(item.attributes)) return [];
    const a = item.attributes;
    return [
      {
        txHash: str(a.tx_hash) ?? "",
        time: str(a.block_timestamp) ?? "",
        kind: str(a.kind) ?? "",
        volumeUsd: num(a.volume_in_usd) ?? 0,
        fromMint: str(a.from_token_address) ?? "",
        toMint: str(a.to_token_address) ?? "",
        fromAmount: num(a.from_token_amount) ?? 0,
        toAmount: num(a.to_token_amount) ?? 0,
        priceFromUsd: num(a.price_from_in_usd) ?? 0,
      },
    ];
  });
}

function authority(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === "" || s.toLowerCase() === "no" || s.toLowerCase() === "null") return null;
  return s;
}

export function parseTokenInfo(json: unknown): TokenInfo {
  if (!isObj(json) || !isObj(json.data) || !isObj(json.data.attributes)) throw new Error("bad token info response");
  const a = json.data.attributes;
  const holders = isObj(a.holders) ? a.holders : {};
  const dist = isObj(holders.distribution_percentage) ? holders.distribution_percentage : {};
  return {
    mint: str(a.address) ?? stripNetwork(json.data.id),
    name: str(a.name) ?? "",
    symbol: str(a.symbol) ?? "",
    decimals: num(a.decimals),
    imageUrl: str(a.image_url),
    coingeckoCoinId: str(a.coingecko_coin_id),
    gtScore: num(a.gt_score),
    gtVerified: typeof a.gt_verified === "boolean" ? a.gt_verified : null,
    holdersCount: num(holders.count),
    top10HoldersPct: num(dist.top_10),
    mintAuthority: authority(a.mint_authority),
    freezeAuthority: authority(a.freeze_authority),
    isHoneypot: str(a.is_honeypot),
  };
}

export function parseTopHolders(json: unknown): TopHolder[] {
  if (!isObj(json) || !isObj(json.data) || !isObj(json.data.attributes)) throw new Error("bad top holders response");
  const list = json.data.attributes.holders;
  if (!Array.isArray(list)) return [];
  return list.flatMap((h) =>
    isObj(h)
      ? [
          {
            address: str(h.address) ?? "",
            amount: num(h.amount) ?? 0,
            percentage: num(h.percentage) ?? 0,
            label: str(h.label),
          },
        ]
      : []
  );
}

export function parseTokenPrices(json: unknown): Record<string, number> {
  if (!isObj(json) || !isObj(json.data) || !isObj(json.data.attributes)) throw new Error("bad token price response");
  const prices = json.data.attributes.token_prices;
  const out: Record<string, number> = {};
  if (!isObj(prices)) return out;
  for (const [k, v] of Object.entries(prices)) {
    const n = num(v);
    if (n !== null && n > 0) out[k] = n;
  }
  return out;
}

export function parseSimplePrice(json: unknown): Record<string, SimplePrice> {
  if (!isObj(json)) throw new Error("bad simple price response");
  const out: Record<string, SimplePrice> = {};
  for (const [id, v] of Object.entries(json)) {
    if (!isObj(v)) continue;
    const usd = num(v.usd);
    if (usd === null) continue;
    out[id] = { usd, usd24hChange: num(v.usd_24h_change) };
  }
  return out;
}

export function parseCoinByContract(json: unknown): CoinByContract {
  if (!isObj(json) || typeof json.id !== "string") throw new Error("bad coin response");
  return { id: json.id, symbol: str(json.symbol) ?? "", name: str(json.name) ?? "" };
}
