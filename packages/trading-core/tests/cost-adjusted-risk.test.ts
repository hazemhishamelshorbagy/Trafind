import { test } from "vitest";
import assert from "node:assert/strict";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle, Strategy } from "../src/backtesting/backtest.types.js";

test("position sizing includes entry/stop slippage and fees", async () => {
  const strategy: Strategy = {
    name: "Cost-adjusted risk test",
    minimumCandles: 1,
    analyze(candles) {
      if (candles.length === 1) {
        return {
          action: "BUY",
          reason: "Test entry",
          stopLoss: 95
        };
      }

      return {
        action: "HOLD",
        reason: "No further signal"
      };
    }
  };

  const candles: Candle[] = [
    {
      openTime: new Date("2026-01-01T00:00:00.000Z"),
      closeTime: new Date("2026-01-01T00:59:59.999Z"),
      open: 100,
      high: 101,
      low: 99,
      close: 100,
      volume: 1
    },
    {
      openTime: new Date("2026-01-01T01:00:00.000Z"),
      closeTime: new Date("2026-01-01T01:59:59.999Z"),
      open: 100,
      high: 101,
      low: 95,
      close: 98,
      volume: 1
    }
  ];

  const result = runBacktestEngine({
    candles,
    strategy,
    config: defaultBacktestConfig
  });

  assert.equal(result.trades.length, 1);
  assert.ok(result.trades[0].pnl >= -10);
  assert.ok(result.trades[0].pnl < 0);

  console.log("Cost-adjusted risk test passed.");
});
