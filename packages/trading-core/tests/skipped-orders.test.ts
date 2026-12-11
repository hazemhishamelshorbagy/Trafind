/**
 * What: Tests that the engine says why a due order was not placed.
 * Why: An order that silently disappears looks like a strategy that never signalled.
 */
import { describe, expect, test } from "vitest";
import type { Candle, Strategy } from "../src/backtesting/backtest.types.js";
import {
  createPaperAccountState,
  processPaperCandle,
  type PaperAccountState,
} from "../src/paper/paper-trading.engine.js";

const SIGNAL_TIME = new Date("2026-01-01T00:00:00Z");
const candle: Candle = {
  openTime: new Date("2026-01-01T01:00:00Z"),
  closeTime: new Date("2026-01-01T01:59:59.999Z"),
  open: 100,
  high: 100,
  low: 100,
  close: 100,
  volume: 1,
};
const hold: Strategy = { name: "Hold", minimumCandles: 1, analyze: () => ({ action: "HOLD", reason: "Hold" }) };

function run(overrides: Partial<PaperAccountState>, allow = true) {
  const account: PaperAccountState = {
    ...createPaperAccountState({
      id: "skip",
      marketType: "SPOT",
      initialCapital: 1000,
      feeRate: 0,
      slippageRate: 0,
      startTime: SIGNAL_TIME,
    }),
    pendingAction: "BUY",
    pendingReason: "Breakout",
    pendingStopLoss: 97,
    pendingSignalOpenTime: SIGNAL_TIME,
    ...overrides,
  };
  return processPaperCandle(account, [candle], candle, hold, undefined, allow);
}

describe("skipped orders", () => {
  test("a placed entry is not a skip", () => {
    const result = run({});
    expect(result.trades).toHaveLength(1);
    expect(result.skippedOrder).toBeNull();
  });

  test("names the order and the signal", () => {
    expect(run({ maxDrawdownLocked: true }).skippedOrder).toEqual({
      action: "BUY",
      code: "RISK_LOCK",
      signalReason: "Breakout",
      signalOpenTime: SIGNAL_TIME,
    });
  });

  test.each([
    ["NO_STOP", { pendingStopLoss: null }],
    ["STOP_PASSED", { pendingStopLoss: 101 }],
    ["DAILY_LOSS_LIMIT", { equity: 1000, dailyStartingEquity: 1100, peakEquity: 1100 }],
    ["DRAWDOWN_LIMIT", { peakEquity: 2000, dailyStartingEquity: 1000 }],
    ["NO_SIZE", { cash: 0, equity: 0 }],
  ] as const)("%s", (code, overrides) => {
    const result = run(overrides);
    expect(result.trades).toEqual([]);
    expect(result.skippedOrder?.code).toBe(code);
  });

  test("order rules give their own reason", () => {
    const account: PaperAccountState = {
      ...createPaperAccountState({
        id: "skip", marketType: "SPOT", initialCapital: 1000, feeRate: 0, slippageRate: 0, startTime: SIGNAL_TIME,
      }),
      pendingAction: "BUY",
      pendingReason: "Breakout",
      pendingStopLoss: 97,
      pendingSignalOpenTime: SIGNAL_TIME,
    };
    const rules = { tickSize: 0.01, stepSize: 0.001, minQuantity: 0.001, maxQuantity: 1000, minNotional: 500 };
    const result = processPaperCandle(account, [candle], candle, hold, undefined, true, undefined, rules);
    expect(result.skippedOrder?.code).toBe("BELOW_MIN_NOTIONAL");
  });

  test("a paused account reports a due entry or exit, not a same-side signal", () => {
    expect(run({}, false).skippedOrder?.code).toBe("ACTIONS_OFF");
    const long = { assetQuantity: 1, cash: 900, averageEntryPrice: 100, stopLossPrice: 90 };
    expect(run({ ...long, pendingAction: "SELL" }, false).skippedOrder?.code).toBe("ACTIONS_OFF");
    expect(run({ ...long, pendingAction: "BUY" }, false).skippedOrder).toBeNull();
    expect(run({ ...long, pendingAction: "BUY" }).skippedOrder).toBeNull();
  });

  test("Spot never reports a short it could not open", () => {
    expect(run({ pendingAction: "SELL" }).skippedOrder).toBeNull();
  });
});
