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
  isFundingTime,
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
  // 1m and 5m are stored intervals; 15m is the case that exposed repeated charges.
  test.each([1, 5, 15, 60])("%im candles pay funding once each at 00, 08 and 16 UTC", (minutes) => {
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
    const step = minutes * 60 * 1000;
    const start = Date.UTC(2026, 0, 1);
    const fundingTimes: string[] = [];

    for (let time = start; time < start + 24 * HOUR; time += step) {
      const current: Candle = {
        ...candle(new Date(time).toISOString(), 100, 101, 99, 100),
        closeTime: new Date(time + step - 1),
      };
      // Like the worker, supply a rate only at funding time; the engine must not need one otherwise.
      const rate = isFundingTime(current.openTime) ? 0.0001 : undefined;
      const result = processPaperCandle(account, [current], current, hold, rate, false);
      for (const trade of result.trades) {
        if (trade.action === "FUNDING") {
          fundingTimes.push(trade.candleOpenTime.toISOString().slice(11, 16));
        }
      }
      account = { ...result.account, id: account.id };
    }

    expect(fundingTimes).toEqual(["00:00", "08:00", "16:00"]);
    expect(account.realizedPnl).toBeCloseTo(-0.03, 10);
  });
});
