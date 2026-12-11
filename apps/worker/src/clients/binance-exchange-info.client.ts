/**
 * What: Reads market-order rules from Binance's public exchange information.
 * Why: Price steps, quantity steps, and minimums differ by symbol and by market.
 */
import type { SaveSymbolRulesInput } from "@trafind/database";
import type { BinanceMarketType } from "../types/market.types.js";
import { retry } from "../utils/retry.js";

const REQUEST_TIMEOUT = 10_000;

class BinanceExchangeInfoError extends Error {
  constructor(
    public readonly status: number,
    statusText: string
  ) {
    super(`Binance exchange info error: ${status} ${statusText}`);
    this.name = "BinanceExchangeInfoError";
  }
}

type Filter = Record<string, unknown>;

function readDecimal(filter: Filter | undefined, field: string): string {
  const value = filter?.[field];
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    !Number.isFinite(Number(value)) ||
    Number(value) < 0
  ) {
    throw new Error(`Invalid Binance rule: ${field}`);
  }
  return value;
}

/** Converts one exchangeInfo symbol entry into market-order rules. */
export function parseSymbolRules(
  entry: unknown,
  marketType: BinanceMarketType
): SaveSymbolRulesInput {
  const { symbol, status, filters } = (entry ?? {}) as Record<string, unknown>;
  if (
    typeof symbol !== "string" ||
    typeof status !== "string" ||
    !Array.isArray(filters)
  ) {
    throw new Error("Invalid Binance symbol information");
  }

  const find = (...types: string[]) =>
    (filters as Filter[]).find((filter) =>
      types.includes(String(filter?.filterType))
    );
  const lot = find("LOT_SIZE");
  const marketLot = find("MARKET_LOT_SIZE");
  const notional = find("NOTIONAL", "MIN_NOTIONAL");

  // Market orders must satisfy both lot filters; Spot uses "0" for "no extra rule".
  const strictest = (field: string, pick: (a: number, b: number) => boolean) => {
    const base = readDecimal(lot, field);
    const extra = marketLot ? readDecimal(marketLot, field) : "0";
    return Number(extra) > 0 && pick(Number(extra), Number(base)) ? extra : base;
  };

  const rules = {
    symbol,
    marketType,
    status,
    tickSize: readDecimal(find("PRICE_FILTER"), "tickSize"),
    stepSize: strictest("stepSize", (extra, base) => extra > base),
    minQuantity: strictest("minQty", (extra, base) => extra > base),
    maxQuantity: strictest("maxQty", (extra, base) => extra < base),
    minNotional: readDecimal(
      notional,
      marketType === "SPOT" ? "minNotional" : "notional"
    )
  };

  if (
    Number(rules.tickSize) <= 0 ||
    Number(rules.stepSize) <= 0 ||
    Number(rules.maxQuantity) <= 0
  ) {
    throw new Error(`Invalid Binance rules for ${symbol}`);
  }
  return rules;
}

export async function fetchBinanceSymbolRules(
  symbol: string,
  marketType: BinanceMarketType
): Promise<SaveSymbolRulesInput> {
  const base =
    marketType === "SPOT"
      ? "https://data-api.binance.vision/api/v3/exchangeInfo"
      : "https://fapi.binance.com/fapi/v1/exchangeInfo";
  const url = `${base}?${new URLSearchParams({ symbol })}`;

  const data = (await retry(
    async () => {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT)
      });
      if (!response.ok) {
        throw new BinanceExchangeInfoError(response.status, response.statusText);
      }
      return response.json();
    },
    {
      shouldRetry: (error) =>
        !(error instanceof BinanceExchangeInfoError) ||
        error.status === 429 ||
        error.status >= 500
    }
  )) as { symbols?: unknown } | null;

  // The Futures endpoint may return every symbol regardless of the parameter.
  const entry = Array.isArray(data?.symbols)
    ? data.symbols.find((item) => item?.symbol === symbol)
    : undefined;
  if (!entry) {
    throw new Error(`${symbol} is not listed on Binance ${marketType}`);
  }
  return parseSymbolRules(entry, marketType);
}

/** One USDT perpetual from Futures exchange information. */
export interface FuturesContractInfo {
  symbol: string;
  underlyingType: string;
  underlyingSubTypes: string[];
  onboardAt: Date;
  status: string;
}

/**
 * Keeps the USDT perpetuals of a Futures exchangeInfo response and skips malformed entries.
 * Share, fund, metal and currency contracts have their own type, TRADIFI_PERPETUAL, and are left out.
 */
export function parseFuturesContracts(data: unknown): FuturesContractInfo[] {
  const symbols = (data as { symbols?: unknown } | null)?.symbols;
  if (!Array.isArray(symbols)) {
    throw new Error("Binance Futures exchange info has no symbol list");
  }
  return symbols.flatMap((entry: Record<string, unknown>) => {
    const { symbol, contractType, quoteAsset, underlyingType, underlyingSubType, onboardDate, status } = entry ?? {};
    if (
      typeof symbol !== "string" ||
      contractType !== "PERPETUAL" ||
      quoteAsset !== "USDT" ||
      typeof onboardDate !== "number" ||
      !Number.isFinite(onboardDate) ||
      typeof status !== "string"
    ) {
      return [];
    }
    return [{
      symbol,
      underlyingType: typeof underlyingType === "string" ? underlyingType : "UNKNOWN",
      underlyingSubTypes: Array.isArray(underlyingSubType)
        ? underlyingSubType.filter((item): item is string => typeof item === "string")
        : [],
      onboardAt: new Date(onboardDate),
      status,
    }];
  });
}

/** Every USDT perpetual Binance Futures lists now, whatever its status. */
export async function fetchFuturesContracts(): Promise<FuturesContractInfo[]> {
  const data = await retry(
    async () => {
      const response = await fetch("https://fapi.binance.com/fapi/v1/exchangeInfo", {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT)
      });
      if (!response.ok) {
        throw new BinanceExchangeInfoError(response.status, response.statusText);
      }
      return response.json();
    },
    {
      shouldRetry: (error) =>
        !(error instanceof BinanceExchangeInfoError) ||
        error.status === 429 ||
        error.status >= 500
    }
  );
  return parseFuturesContracts(data);
}
