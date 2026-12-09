import { describe, it, expect } from "vitest";
import { runBacktestEngine } from "../backtest-engine.js";
import { defaultBacktestConfig } from "../backtest.config.js";
import type { Candle, Strategy } from "../backtest.types.js";

function makeCandle(openTime: string, open: number, high: number, low: number, close: number): Candle {
  const start = new Date(openTime);
  return {
    openTime: start,
    closeTime: new Date(start.getTime() + 60 * 60 * 1000),
    open,
    high,
    low,
    close,
    volume: 1,
  };
}

describe("runBacktestEngine", () => {
  it("fills entry at next candle open (not current candle close)", () => {
    // Strategy buys on candle 0, expects entry at candle 1's open
    const strategy: Strategy = {
      name: "Test Entry",
      minimumCandles: 1,
      analyze(candles) {
        if (candles.length === 1) {
          return { action: "BUY", reason: "Entry", stopLoss: 95 };
        }
        return { action: "HOLD", reason: "No further signal" };
      },
    };

    const candles: Candle[] = [
      makeCandle("2026-01-01T00:00:00Z", 100, 101, 99, 100),
      makeCandle("2026-01-01T01:00:00Z", 110, 111, 109, 108), // entry at 110 (open), not 100 (prev close)
      makeCandle("2026-01-01T02:00:00Z", 108, 109, 107, 107),
    ];

    const result = runBacktestEngine({ candles, strategy, config: defaultBacktestConfig });
    expect(result.trades.length).toBe(1);
    // Entry price should reflect slippage on candle 1's open (110)
    expect(result.trades[0].entryPrice).toBeGreaterThan(110);
    expect(result.trades[0].entryPrice).toBeLessThan(111);
  });

  it("fills gap past stop at candle open", () => {
    const strategy: Strategy = {
      name: "Test Gap",
      minimumCandles: 1,
      analyze(candles) {
        if (candles.length === 1) {
          return { action: "BUY", reason: "Entry", stopLoss: 95 };
        }
        return { action: "HOLD", reason: "No further signal" };
      },
    };

    const candles: Candle[] = [
      makeCandle("2026-01-01T00:00:00Z", 100, 101, 99, 100),
      makeCandle("2026-01-01T01:00:00Z", 100, 101, 99, 100), // entry at 100 (open), stop=95
      makeCandle("2026-01-01T02:00:00Z", 90, 91, 89, 90),   // gaps below stop 95 at open
    ];

    const result = runBacktestEngine({ candles, strategy, config: defaultBacktestConfig });
    expect(result.trades.length).toBe(1);
    // Stop fill should be at candle open (90), not stop price (95), because open < stop
    expect(result.trades[0].exitPrice).toBeCloseTo(90 * (1 - defaultBacktestConfig.slippageRate), 4);
  });

  it("fills non-gap stop at stop price", () => {
    const strategy: Strategy = {
      name: "Test NonGap",
      minimumCandles: 1,
      analyze(candles) {
        if (candles.length === 1) {
          return { action: "BUY", reason: "Entry", stopLoss: 95 };
        }
        return { action: "HOLD", reason: "No further signal" };
      },
    };

    const candles: Candle[] = [
      makeCandle("2026-01-01T00:00:00Z", 100, 101, 99, 100),
      makeCandle("2026-01-01T01:00:00Z", 98, 99, 94, 97), // open >= stop (98 >= 95), low <= stop (94 <= 95)
      makeCandle("2026-01-01T02:00:00Z", 97, 98, 96, 97),
    ];

    const result = runBacktestEngine({ candles, strategy, config: defaultBacktestConfig });
    expect(result.trades.length).toBe(1);
    // Stop fill should be at stop price (95), not open (98), because open >= stop
    expect(result.trades[0].exitPrice).toBeCloseTo(95 * (1 - defaultBacktestConfig.slippageRate), 4);
  });

  it("requires at least 2 candles", () => {
    const strategy: Strategy = {
      name: "Test",
      minimumCandles: 1,
      analyze: () => ({ action: "HOLD", reason: "none" }),
    };

    const candles: Candle[] = [makeCandle("2026-01-01T00:00:00Z", 100, 101, 99, 100)];
    expect(() =>
      runBacktestEngine({ candles, strategy, config: defaultBacktestConfig })
    ).toThrow("At least two candles are required");
  });
});