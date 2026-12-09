import { afterEach, describe, expect, test, vi } from "vitest";
import {
  fetchBinanceSymbolRules,
  parseSymbolRules
} from "../../clients/binance-exchange-info.client.js";
import { createSymbolRulesSync } from "../symbol-rules.service.js";

// Trimmed from Binance's live responses.
const spotBtc = {
  symbol: "BTCUSDT",
  status: "TRADING",
  filters: [
    { filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01000000" },
    { filterType: "LOT_SIZE", minQty: "0.00001000", maxQty: "9000.00000000", stepSize: "0.00001000" },
    { filterType: "MARKET_LOT_SIZE", minQty: "0.00000000", maxQty: "166.38005450", stepSize: "0.00000000" },
    { filterType: "NOTIONAL", minNotional: "5.00000000", maxNotional: "9000000.00000000" }
  ]
};
const futuresBtc = {
  symbol: "BTCUSDT",
  status: "TRADING",
  filters: [
    { filterType: "PRICE_FILTER", tickSize: "0.10" },
    { filterType: "LOT_SIZE", minQty: "0.001", maxQty: "1000", stepSize: "0.001" },
    { filterType: "MARKET_LOT_SIZE", minQty: "0.001", maxQty: "120", stepSize: "0.001" },
    { filterType: "MIN_NOTIONAL", notional: "50" }
  ]
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseSymbolRules", () => {
  test("Spot: a zero market filter means the normal lot rule applies", () => {
    expect(parseSymbolRules(spotBtc, "SPOT")).toEqual({
      symbol: "BTCUSDT",
      marketType: "SPOT",
      status: "TRADING",
      tickSize: "0.01000000",
      stepSize: "0.00001000",
      minQuantity: "0.00001000",
      maxQuantity: "166.38005450",
      minNotional: "5.00000000"
    });
  });

  test("Futures: reads its own minimum value and market maximum", () => {
    expect(parseSymbolRules(futuresBtc, "USD_M_FUTURES")).toMatchObject({
      tickSize: "0.10",
      maxQuantity: "120",
      minNotional: "50"
    });
  });

  test.each(["PRICE_FILTER", "LOT_SIZE", "NOTIONAL"])("fails without %s", (type) => {
    const entry = {
      ...spotBtc,
      filters: spotBtc.filters.filter((filter) => filter.filterType !== type)
    };
    expect(() => parseSymbolRules(entry, "SPOT")).toThrow(/Invalid Binance rule/);
  });
});

test("fetch picks the requested symbol from a full listing", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ symbols: [{ ...futuresBtc, symbol: "ETHUSDT" }, futuresBtc] })
  );
  expect((await fetchBinanceSymbolRules("BTCUSDT", "USD_M_FUTURES")).symbol).toBe("BTCUSDT");
  await expect(fetchBinanceSymbolRules("NOPEUSDT", "USD_M_FUTURES")).rejects.toThrow(/not listed/);
});

test("sync runs daily per market and retries after a failure", async () => {
  let now = 0;
  let fail = true;
  const saved: string[] = [];
  const sync = createSymbolRulesSync({
    now: () => now,
    fetchRules: async (symbol, marketType) => {
      if (fail) {
        throw new Error("Binance unavailable");
      }
      return { ...parseSymbolRules(spotBtc, "SPOT"), symbol, marketType };
    },
    save: async (rules) => {
      saved.push(`${rules.symbol}:${rules.marketType}`);
    }
  });

  await expect(sync("BTCUSDT", "SPOT")).rejects.toThrow("Binance unavailable");
  fail = false;
  expect(await sync("BTCUSDT", "SPOT")).toEqual({ status: "TRADING" });
  expect(await sync("BTCUSDT", "SPOT")).toBeNull();
  expect(await sync("BTCUSDT", "USD_M_FUTURES")).toEqual({ status: "TRADING" });
  now += 24 * 3_600_000;
  expect(await sync("BTCUSDT", "SPOT")).toEqual({ status: "TRADING" });
  expect(saved).toEqual(["BTCUSDT:SPOT", "BTCUSDT:USD_M_FUTURES", "BTCUSDT:SPOT"]);
});
