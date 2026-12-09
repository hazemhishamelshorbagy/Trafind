import { describe, expect, test } from "vitest";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle, Strategy } from "../src/backtesting/backtest.types.js";
import {
  createPaperAccountState,
  DEFAULT_PAPER_RISK_CONFIG,
  processPaperCandle,
  type PaperAccountState,
} from "../src/paper/paper-trading.engine.js";
import {
  fitEntryQuantity,
  floorToStep,
  validateSymbolRules,
  type SymbolRules,
} from "../src/paper/symbol-rules.js";

const HOUR = 3_600_000;
const loose: SymbolRules = {
  tickSize: 0.01,
  stepSize: 0.001,
  minQuantity: 0.001,
  maxQuantity: 1_000,
  minNotional: 5,
};

function candle(hour: number, open: number, low = open): Candle {
  const time = Date.UTC(2026, 0, 1, 1) + hour * HOUR;
  return {
    openTime: new Date(time),
    closeTime: new Date(time + HOUR - 1),
    open,
    high: open,
    low,
    close: low,
    volume: 1,
  };
}

const hold: Strategy = {
  name: "Hold",
  minimumCandles: 1,
  analyze: () => ({ action: "HOLD", reason: "Hold" }),
};

function enter(
  rules: SymbolRules | null,
  overrides: Partial<PaperAccountState> = {},
  low = 100,
) {
  const account: PaperAccountState = {
    ...createPaperAccountState({
      id: "rules",
      marketType: "SPOT",
      initialCapital: 1000,
      feeRate: 0,
      slippageRate: 0,
      startTime: new Date("2026-01-01T00:00:00Z"),
    }),
    pendingAction: "BUY",
    pendingStopLoss: 97.006,
    ...overrides,
  };
  const current = candle(0, 100, low);
  return processPaperCandle(
    account, [current], current, hold, undefined, true, DEFAULT_PAPER_RISK_CONFIG, rules,
  );
}

describe("floorToStep", () => {
  test.each([
    [0.3, 0.1, 0.3],
    [0.29999, 0.1, 0.2],
    [4.35, 0.01, 4.35],
    [1.23456789, 0.00001, 1.23456],
    [0.00000029, 1e-8, 0.00000029],
    [1234.9, 1, 1234],
    [7.4, 2.5, 5],
    [0.0004, 0.001, 0],
  ])("%d with step %d is %d", (value, step, expected) => {
    expect(floorToStep(value, step)).toBe(expected);
  });

  test("never exceeds the value and is always within one step of it", () => {
    for (const step of [1e-8, 0.00001, 0.001, 0.01, 0.1, 1]) {
      for (let i = 1; i <= 2_000; i++) {
        const value = i * 0.0173 + step * i;
        const result = floorToStep(value, step);
        expect(result).toBeLessThanOrEqual(value);
        expect(value - result).toBeLessThan(step * 1.000001);
      }
    }
  });
});

describe("fitEntryQuantity", () => {
  test("rejects small orders and caps large ones", () => {
    expect(fitEntryQuantity(0.0009, 1e6, loose).rejection).toBe("BELOW_MIN_QUANTITY");
    expect(fitEntryQuantity(0.049, 100, loose).rejection).toBe("BELOW_MIN_NOTIONAL");
    expect(fitEntryQuantity(0.05, 100, loose)).toEqual({ quantity: 0.05, rejection: null });
    expect(fitEntryQuantity(5_000, 100, loose).quantity).toBe(1_000);
  });
});

test("validateSymbolRules rejects unusable rules", () => {
  expect(() => validateSymbolRules(loose)).not.toThrow();
  for (const bad of [{ stepSize: 0 }, { tickSize: NaN }, { maxQuantity: 0 }, { minNotional: -1 }]) {
    expect(() => validateSymbolRules({ ...loose, ...bad })).toThrow("Invalid symbol rules");
  }
});

describe("entries in the shared engine", () => {
  test("rounds the stop to a tick, then sizes for that stop and rounds down", () => {
    const { account, trades, rejectedEntry } = enter(loose);
    expect(account.stopLossPrice).toBe(97);
    // 1% of 1000 over 3 per unit is 3.3333.
    expect(trades[0].quantity).toBe(3.333);
    expect(account.cash).toBeCloseTo(1000 - 333.3, 8);
    expect(rejectedEntry).toBeNull();
  });

  test("skips an entry below the minimum value and leaves the account flat", () => {
    const { account, trades, rejectedEntry } = enter({ ...loose, minNotional: 500 });
    expect(rejectedEntry).toBe("BELOW_MIN_NOTIONAL");
    expect(trades).toEqual([]);
    expect(account).toMatchObject({ cash: 1000, equity: 1000, assetQuantity: 0, pendingAction: null });
  });

  test("Spot must meet the minimum at the stop; Futures only at entry", () => {
    // Worth 333.3 at entry and 323.3 at the stop.
    const rules = { ...loose, minNotional: 330 };
    expect(enter(rules).rejectedEntry).toBe("BELOW_MIN_NOTIONAL");
    expect(enter(rules, { marketType: "USD_M_FUTURES" }).trades[0].quantity).toBe(3.333);
  });

  test("a stop always closes the whole position, whatever the rules say", () => {
    const { account, trades } = enter(
      { ...loose, minNotional: 1e6, minQuantity: 100 },
      {
        cash: 876.5432,
        assetQuantity: 1.2345678,
        averageEntryPrice: 100,
        stopLossPrice: 97,
        pendingAction: null,
        pendingStopLoss: null,
      },
      96,
    );
    expect(trades).toMatchObject([{ action: "SELL", quantity: 1.2345678, executionPrice: 97 }]);
    expect(account.assetQuantity).toBe(0);
  });

  test("without rules, sizing is unchanged", () => {
    const { account, trades } = enter(null);
    expect(account.stopLossPrice).toBe(97.006);
    expect(trades[0].quantity).toBeCloseTo(10 / 2.994, 10);
  });
});

test("a backtest applies the rules and counts skipped entries", () => {
  const strategy: Strategy = {
    name: "Always buy",
    minimumCandles: 1,
    analyze: () => ({ action: "BUY", reason: "Entry", stopLoss: 97.006 }),
  };
  const run = (rules?: SymbolRules) =>
    runBacktestEngine({
      candles: [0, 1, 2, 3].map((hour) => candle(hour, 100)),
      strategy,
      config: { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0 },
      rules,
    });

  expect(run(loose).fills[0].quantity).toBe(3.333);
  expect(run(loose).rejectedEntries).toBe(0);
  expect(run({ ...loose, minNotional: 500 })).toMatchObject({ trades: [], rejectedEntries: 3 });
  expect(run().rejectedEntries).toBe(0);
});
