/**
 * What: Reads the worker's trading symbols from the environment.
 * Why: Keeps env access in the app while validation lives in trading-core,
 * shared with the API.
 */
import { readTradingSymbols } from "@trafind/trading-core";

/** TRADING_SYMBOLS (comma-separated), legacy SYMBOL, or the shared default list. */
export function getTradingSymbols(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string[] {
  return readTradingSymbols(env);
}
