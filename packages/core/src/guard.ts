import { EXT, type MintAccount } from "./chain/accounts.js";
import type { TokenInfo, TopHolder } from "./coingecko/types.js";
import { POOL_GUARD_DEFAULTS, pegEntry } from "./config.js";
import type { SourceKind } from "./types.js";

export type CheckLevel = "pass" | "warn" | "block" | "unknown";

export interface GuardCheck {
  id: string;
  level: CheckLevel;
  text: string;
  source: SourceKind;
}

export interface TokenSafety {
  mint: string;
  symbol: string;
  verdict: "ok" | "warn" | "blocked";
  checks: GuardCheck[];
}

export interface PoolGuardVerdict {
  verdict: "ok" | "warn" | "blocked";
  checks: GuardCheck[];
  tokens: TokenSafety[];
}

function verdictOf(checks: GuardCheck[]): "ok" | "warn" | "blocked" {
  if (checks.some((c) => c.level === "block")) return "blocked";
  if (checks.some((c) => c.level === "warn")) return "warn";
  return "ok";
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/**
 * Token safety check (SPEC §4.1 #2). CoinGecko token info is the primary data; the on-chain mint
 * account is used for Token-2022 extensions and as the authority source when available.
 */
export function tokenSafety(params: {
  mint: string;
  symbol?: string;
  info?: TokenInfo | null;
  /** "needs-plan" when top holders are not available on the current CoinGecko plan. */
  topHolders?: TopHolder[] | "needs-plan" | null;
  onchain?: MintAccount | null;
}): TokenSafety {
  const { info, onchain } = params;
  const symbol = params.symbol ?? info?.symbol ?? params.mint.slice(0, 4);
  const checks: GuardCheck[] = [];
  const known = pegEntry(params.mint);

  const mintAuth = onchain ? onchain.mintAuthority : info ? info.mintAuthority : undefined;
  const authSrc: SourceKind = onchain ? "onchain" : "coingecko";
  if (mintAuth === undefined) {
    checks.push({ id: "mint-authority", level: "unknown", text: "Mint authority unknown.", source: "coingecko" });
  } else if (mintAuth) {
    checks.push({
      id: "mint-authority",
      level: "warn",
      text: `${symbol} can still be minted by its issuer${known ? " (normal for this issuer-backed token)" : ""}.`,
      source: authSrc,
    });
  } else {
    checks.push({ id: "mint-authority", level: "pass", text: "Mint authority renounced.", source: authSrc });
  }

  const freezeAuth = onchain ? onchain.freezeAuthority : info ? info.freezeAuthority : undefined;
  if (freezeAuth === undefined) {
    checks.push({ id: "freeze-authority", level: "unknown", text: "Freeze authority unknown.", source: "coingecko" });
  } else if (freezeAuth) {
    checks.push({
      id: "freeze-authority",
      level: "warn",
      text: `The issuer of ${symbol} can freeze token accounts${known ? " (normal for regulated stablecoins and wrapped assets)" : ""}.`,
      source: authSrc,
    });
  } else {
    checks.push({ id: "freeze-authority", level: "pass", text: "No freeze authority.", source: authSrc });
  }

  if (onchain?.isToken2022) {
    const ext = onchain.extensions;
    if (ext.transferFeeActive) {
      checks.push({
        id: "transfer-fee",
        level: "block",
        text: `${symbol} charges a ${(ext.transferFeeBps ?? 0) / 100} % transfer fee (Token-2022) — not supported yet.`,
        source: "onchain",
      });
    } else if (ext.types.includes(EXT.TransferFeeConfig)) {
      checks.push({
        id: "transfer-fee",
        level: "warn",
        text: `${symbol} has a transfer-fee extension (currently 0 %); the issuer can turn it on.`,
        source: "onchain",
      });
    }
    if (ext.transferHookProgram) {
      checks.push({
        id: "transfer-hook",
        level: "block",
        text: `${symbol} runs a transfer-hook program on every transfer — not supported yet.`,
        source: "onchain",
      });
    } else if (ext.types.includes(EXT.TransferHook)) {
      checks.push({
        id: "transfer-hook",
        level: "warn",
        text: `${symbol} has a transfer-hook extension (no program set now).`,
        source: "onchain",
      });
    }
    if (ext.nonTransferable) {
      checks.push({ id: "non-transferable", level: "block", text: `${symbol} is non-transferable.`, source: "onchain" });
    }
    if (ext.permanentDelegate) {
      checks.push({
        id: "permanent-delegate",
        level: "warn",
        text: `${symbol} has a permanent delegate that can move anyone's tokens.`,
        source: "onchain",
      });
    }
    if (ext.defaultAccountStateFrozen) {
      checks.push({ id: "default-frozen", level: "warn", text: `New ${symbol} accounts start frozen.`, source: "onchain" });
    }
  }

  if (info) {
    if (info.isHoneypot === "yes" || info.isHoneypot === "true") {
      checks.push({ id: "honeypot", level: "block", text: "CoinGecko flags this token as a honeypot.", source: "coingecko" });
    }
    if (info.gtScore !== null) {
      checks.push({
        id: "gt-score",
        level: info.gtScore < 30 ? "warn" : "pass",
        text: `GeckoTerminal trust score ${Math.round(info.gtScore)}/100${info.gtVerified ? ", verified" : ""}.`,
        source: "coingecko",
      });
    }
    if (info.top10HoldersPct !== null) {
      checks.push({
        id: "holder-concentration",
        level: info.top10HoldersPct > 80 ? "warn" : "pass",
        text: `Top 10 holders own ${info.top10HoldersPct.toFixed(1)} %${
          info.holdersCount ? ` (${info.holdersCount.toLocaleString("en-US")} holders)` : ""
        }.`,
        source: "coingecko",
      });
    }
  } else {
    checks.push({ id: "coingecko-info", level: "unknown", text: "CoinGecko token info unavailable.", source: "coingecko" });
  }

  if (params.topHolders === "needs-plan") {
    checks.push({
      id: "top-holders",
      level: "unknown",
      text: "Top holder list is available with the CoinGecko Analyst plan.",
      source: "coingecko",
    });
  } else if (Array.isArray(params.topHolders) && params.topHolders.length > 0) {
    const top = params.topHolders[0]!;
    checks.push({
      id: "top-holders",
      level: top.percentage > 50 ? "warn" : "pass",
      text: `Largest holder owns ${top.percentage.toFixed(1)} %${top.label ? ` (${top.label})` : ""}.`,
      source: "coingecko",
    });
  }
  return { mint: params.mint, symbol, verdict: verdictOf(checks), checks };
}

/** Pool guard (SPEC §4.3). Token-level blocks and warnings propagate to the pool verdict. */
export function poolGuard(params: {
  ownedByWhirlpoolProgram: boolean;
  tvlUsd: number | null;
  volume24hUsd: number | null;
  poolCreatedAt?: string | null;
  tokens: TokenSafety[];
  minTvlUsd?: number;
  minVolume24hUsd?: number;
  now?: Date;
}): PoolGuardVerdict {
  const minTvl = params.minTvlUsd ?? POOL_GUARD_DEFAULTS.minTvlUsd;
  const minVol = params.minVolume24hUsd ?? POOL_GUARD_DEFAULTS.minVolume24hUsd;
  const checks: GuardCheck[] = [];
  checks.push(
    params.ownedByWhirlpoolProgram
      ? { id: "whirlpool-program", level: "pass", text: "Pool account is owned by the Orca Whirlpool program.", source: "onchain" }
      : { id: "whirlpool-program", level: "block", text: "Not an Orca Whirlpool pool.", source: "onchain" }
  );
  if (params.tvlUsd === null) {
    checks.push({ id: "tvl", level: "unknown", text: "Liquidity (TVL) unknown.", source: "coingecko" });
  } else {
    checks.push({
      id: "tvl",
      level: params.tvlUsd >= minTvl ? "pass" : "block",
      text: `Liquidity ${usd(params.tvlUsd)} (minimum ${usd(minTvl)}).`,
      source: "coingecko",
    });
  }
  if (params.volume24hUsd === null) {
    checks.push({ id: "volume", level: "unknown", text: "24h volume unknown.", source: "coingecko" });
  } else {
    checks.push({
      id: "volume",
      level: params.volume24hUsd >= minVol ? "pass" : "block",
      text: `24h volume ${usd(params.volume24hUsd)} (minimum ${usd(minVol)}).`,
      source: "coingecko",
    });
  }
  if (params.poolCreatedAt) {
    const ageDays = ((params.now ?? new Date()).getTime() - Date.parse(params.poolCreatedAt)) / 86_400_000;
    if (Number.isFinite(ageDays)) {
      checks.push({
        id: "pool-age",
        level: ageDays < 7 ? "warn" : "pass",
        text: `Pool is ${ageDays < 1 ? "less than a day" : `${Math.floor(ageDays)} days`} old.`,
        source: "coingecko",
      });
    }
  }
  const all = [...checks, ...params.tokens.flatMap((t) => t.checks)];
  return { verdict: verdictOf(all), checks, tokens: params.tokens };
}
