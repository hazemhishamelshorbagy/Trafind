import { describe, expect, test } from "vitest";
import {
  DEFAULT_TRADING_SYMBOLS,
  MAX_TRADING_SYMBOLS,
  parseTradingSymbols,
  readTradingSymbols,
} from "../src/config/trading-symbols.js";

describe("parseTradingSymbols", () => {
  test("defaults to the five collected markets, SOLUSDT first", () => {
    expect(parseTradingSymbols(undefined)).toEqual([
      "SOLUSDT",
      "BTCUSDT",
      "ETHUSDT",
      "BNBUSDT",
      "XRPUSDT",
    ]);
  });

  test("trims, upper-cases, and de-duplicates in order", () => {
    expect(parseTradingSymbols(" solusdt, BTCUSDT ,SOLUSDT,1000pepeusdt")).toEqual([
      "SOLUSDT",
      "BTCUSDT",
      "1000PEPEUSDT",
    ]);
  });

  test("rejects empty entries and malformed symbols", () => {
    expect(() => parseTradingSymbols("")).toThrow(/no empty entries/);
    expect(() => parseTradingSymbols(" \t ")).toThrow(/no empty entries/);
    expect(() => parseTradingSymbols("SOLUSDT,,BTCUSDT")).toThrow(/no empty entries/);
    expect(() => parseTradingSymbols("SOL/USDT")).toThrow(/Invalid trading symbol/);
    expect(() => parseTradingSymbols("SOLUSDT;DROP")).toThrow(/Invalid trading symbol/);
    expect(() => parseTradingSymbols("A".repeat(21))).toThrow(/Invalid trading symbol/);
  });

  test("caps the number of symbols", () => {
    const tooMany = Array.from({ length: MAX_TRADING_SYMBOLS + 1 }, (_, i) => `COIN${i}USDT`);
    expect(() => parseTradingSymbols(tooMany.join(","))).toThrow(/At most/);
    expect(parseTradingSymbols(tooMany.slice(0, MAX_TRADING_SYMBOLS).join(","))).toHaveLength(
      MAX_TRADING_SYMBOLS,
    );
  });
});

describe("readTradingSymbols", () => {
  test("prefers TRADING_SYMBOLS, then legacy SYMBOL, then the default", () => {
    expect(readTradingSymbols({ TRADING_SYMBOLS: "BTCUSDT", SYMBOL: "SOLUSDT" })).toEqual(["BTCUSDT"]);
    expect(readTradingSymbols({ SYMBOL: "ethusdt" })).toEqual(["ETHUSDT"]);
    expect(readTradingSymbols({})).toEqual([...DEFAULT_TRADING_SYMBOLS]);
  });
});
