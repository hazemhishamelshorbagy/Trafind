import { describe, expect, test } from "vitest";
import { DEFAULT_TRADING_SYMBOLS } from "@trafind/trading-core";
import { envSchema } from "../config/env.js";
import { createTradingSymbolSchema } from "../schemas/trading-symbol.schema.js";
import { candlesQuerySchema } from "../schemas/validation-schema.js";

describe("API trading symbols", () => {
  test("env defaults to the shared list and accepts a configured list", () => {
    expect(envSchema.parse({ NODE_ENV: "test" }).tradingSymbols).toEqual([
      ...DEFAULT_TRADING_SYMBOLS,
    ]);
    expect(
      envSchema.parse({ NODE_ENV: "test", TRADING_SYMBOLS: "solusdt,BTCUSDT" }).tradingSymbols,
    ).toEqual(["SOLUSDT", "BTCUSDT"]);
    expect(envSchema.parse({ NODE_ENV: "test", SYMBOL: "ETHUSDT" }).tradingSymbols).toEqual([
      "ETHUSDT",
    ]);
  });

  test("env rejects malformed symbol lists", () => {
    const result = envSchema.safeParse({ NODE_ENV: "test", TRADING_SYMBOLS: "SOL/USDT" });
    expect(result.success).toBe(false);
    expect(envSchema.safeParse({ NODE_ENV: "test", TRADING_SYMBOLS: "" }).success).toBe(false);
  });

  test("request symbols must be in the configured list", () => {
    const schema = createTradingSymbolSchema(["SOLUSDT", "BTCUSDT"]);
    expect(schema.parse("btcusdt")).toBe("BTCUSDT");
    expect(schema.safeParse("ETHUSDT").success).toBe(false);
  });

  test("candle queries use the process's configured symbols", () => {
    expect(candlesQuerySchema.parse({ symbol: "SOLUSDT" }).symbol).toBe("SOLUSDT");
    expect(candlesQuerySchema.safeParse({ symbol: "DOGEUSDT" }).success).toBe(false);
  });
});
