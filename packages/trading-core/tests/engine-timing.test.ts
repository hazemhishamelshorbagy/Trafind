/**
 * What: Timing cases for the shared engine: when entries fill, where stops
 * fill, and how often Futures funding is charged.
 * Why: Ported from main's worker-side tests during the merge so they run
 * against the single engine in trading-core.
 */
import { describe, expect, test } from "vitest";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle, Strategy } from "../src/backtesting/backtest.types.js";
import {
  createPaperAccountState,
  processPaperCandle,
  type PaperAccountState,
} from "../src/paper/paper-trading.engine.js";

const HOUR = 60 * 60 * 1000;

function candle(openTime: string, open: number, high: number, low: number, close: number): Candle {
  const start = new Date(openTime);
  return {
    openTime: start,
    closeTime: new Date(start.getTime() + HOUR - 1),
    open,
    high,
    low,
    close,
    volume: 1,
  };
}

const buyOnFirstCandle: Strategy = {
  name: "Buy on first candle",
  minimumCandles: 1,
  analyze(candles) {
    return candles.length === 1
      ? { action: "BUY", reason: "Entry", stopLoss: 95 }
      : { action: "HOLD", reason: "Hold" };
  },
};

const hold: Strategy = {
  name: "Hold",
  minimumCandles: 1,
  analyze: () => ({ action: "HOLD", reason: "Hold" }),
};

describe("backtest fill timing", () => {
  test("a signal on candle i fills at candle i+1's open, not candle i's close", () => {
    const result = runBacktestEngine({
      candles: [
        candle("2026-01-01T00:00:00Z", 100, 101, 99, 100),
        candle("2026-01-01T01:00:00Z", 110, 111, 109, 108),
        candle("2026-01-01T02:00:00Z", 108, 109, 107, 107),
      ],
      strategy: buyOnFirstCandle,
      config: defaultBacktestConfig,
    });
    expect(result.trades[0].entryPrice).toBeCloseTo(110 * (1 + defaultBacktestConfig.slippageRate), 10);
  });

  test("a stop touched without a gap fills at the stop price, less slippage", () => {
    const result = runBacktestEngine({
      candles: [
        candle("2026-01-01T00:00:00Z", 100, 101, 99, 100),
        candle("2026-01-01T01:00:00Z", 98, 99, 94, 97),
        candle("2026-01-01T02:00:00Z", 97, 98, 96, 97),
      ],
      strategy: buyOnFirstCandle,
      config: defaultBacktestConfig,
    });
    expect(result.trades[0].exitReason).toBe("STOP_LOSS");
    expect(result.trades[0].exitPrice).toBeCloseTo(95 * (1 - defaultBacktestConfig.slippageRate), 10);
  });

  test("requires at least two candles", () => {
    expect(() =>
      runBacktestEngine({
        candles: [candle("2026-01-01T00:00:00Z", 100, 101, 99, 100)],
        strategy: hold,
        config: defaultBacktestConfig,
      }),
    ).toThrow("At least two candles are required");
  });
});

describe("Futures funding", () => {
  test("1h candles pay funding exactly at 00, 08 and 16 UTC", () => {
    let account: PaperAccountState = {
      ...createPaperAccountState({
        id: "funding",
        marketType: "USD_M_FUTURES",
        initialCapital: 1000,
        feeRate: 0.001,
        slippageRate: 0.0005,
        startTime: new Date("2026-01-01T00:00:00Z"),
      }),
      cash: 900,
      assetQuantity: 1,
      averageEntryPrice: 100,
      isolatedMargin: 100,
      lastMarkPrice: 100,
    };
    const candles = Array.from({ length: 24 }, (_, h) =>
      candle(`2026-01-01T${String(h).padStart(2, "0")}:00:00Z`, 100, 101, 99, 100),
    );
    const fundingHours: number[] = [];

    candles.forEach((current, i) => {
      const result = processPaperCandle(account, candles.slice(0, i + 1), current, hold, 0.0001, false);
      if (result.trades.some((trade) => trade.action === "FUNDING")) {
        fundingHours.push(current.openTime.getUTCHours());
      }
      account = { ...result.account, id: account.id };
    });

    expect(fundingHours).toEqual([0, 8, 16]);
  });
});
