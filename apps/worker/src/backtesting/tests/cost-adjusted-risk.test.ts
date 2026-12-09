import { describe, it, expect } from "vitest";
import { defaultBacktestConfig } from "../backtest.config.js";
import { runBacktestEngine } from "../backtest-engine.js";
import type { Candle, Strategy } from "../backtest.types.js";

describe("cost-adjusted risk", () => {
  it("produces exactly one losing trade within expected bounds", () => {
    const strategy: Strategy = {
      name: "Cost-adjusted risk test",
      minimumCandles: 1,
      analyze(candles) {
        if (candles.length === 1) {
          return { action: "BUY", reason: "Test entry", stopLoss: 95 };
        }
        return { action: "HOLD", reason: "No further signal" };
      },
    };

    const candles: Candle[] = [
      {
        openTime: new Date("2026-01-01T00:00:00.000Z"),
        closeTime: new Date("2026-01-01T00:59:59.999Z"),
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 1,
      },
      {
        openTime: new Date("2026-01-01T01:00:00.000Z"),
        closeTime: new Date("2026-01-01T01:59:59.999Z"),
        open: 100,
        high: 101,
        low: 95,
        close: 98,
        volume: 1,
      },
    ];

    const result = runBacktestEngine({
      candles,
      strategy,
      config: defaultBacktestConfig,
    });

    expect(result.trades.length).toBe(1);
    expect(result.trades[0].pnl).toBeGreaterThanOrEqual(-10);
    expect(result.trades[0].pnl).toBeLessThan(0);
  });
});