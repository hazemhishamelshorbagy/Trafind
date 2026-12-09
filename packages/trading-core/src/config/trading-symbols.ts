/**
 * What: Parses and validates the list of symbols the system trades.
 * Why: Worker and API must agree on one validated symbol list instead of
 * hard-coding a single market. Reading the environment stays in the apps.
 */

/** SOLUSDT stays first: the API uses the first symbol when a request names none. */
export const DEFAULT_TRADING_SYMBOLS: readonly string[] = [
  "SOLUSDT",
  "BTCUSDT",
  "ETHUSDT",
  "BNBUSDT",
  "XRPUSDT",
];

/**
 * Each symbol opens three Binance WebSocket connections and its own repair
 * cycle. Raise this only after feeds move to combined streams and REST
 * request weight is budgeted across symbols.
 */
export const MAX_TRADING_SYMBOLS = 10;

/** Binance symbols are upper-case letters and digits; storage allows 20 chars. */
export const TRADING_SYMBOL_PATTERN = /^[A-Z0-9]{2,20}$/;

export function isValidTradingSymbol(symbol: string): boolean {
  return TRADING_SYMBOL_PATTERN.test(symbol);
}

/**
 * Parses a comma-separated symbol list such as "SOLUSDT,BTCUSDT".
 * Undefined falls back to the default list; anything present must be valid.
 * Symbols are trimmed and upper-cased, and duplicates are removed in order.
 */
export function parseTradingSymbols(raw: string | undefined): string[] {
  if (raw === undefined) {
    return [...DEFAULT_TRADING_SYMBOLS];
  }

  const symbols = raw.split(",").map((entry) => entry.trim().toUpperCase());

  if (symbols.some((symbol) => symbol.length === 0)) {
    throw new Error(
      "Trading symbols must be a comma-separated list with no empty entries",
    );
  }

  const invalid = symbols.filter((symbol) => !isValidTradingSymbol(symbol));
  if (invalid.length > 0) {
    throw new Error(`Invalid trading symbol(s): ${invalid.join(", ")}`);
  }

  const unique = [...new Set(symbols)];
  if (unique.length > MAX_TRADING_SYMBOLS) {
    throw new Error(
      `At most ${MAX_TRADING_SYMBOLS} trading symbols are supported, got ${unique.length}`,
    );
  }

  return unique;
}

/**
 * Reads TRADING_SYMBOLS, falling back to the legacy single-symbol SYMBOL
 * variable so existing deployments keep working.
 */
export function readTradingSymbols(
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  return parseTradingSymbols(env.TRADING_SYMBOLS ?? env.SYMBOL);
}
