import { describe, expect, test } from "vitest";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle, PositionTarget, Strategy } from "../src/backtesting/backtest.types.js";
import { createPaperAccountState, processPaperCandle } from "../src/paper/paper-trading.engine.js";
import { createTrendEnsembleStrategy, findTrendDays } from "../src/strategies/trend-ensemble.strategy.js";

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2025, 0, 1);

function toCandles(closes: number[], opens = closes): Candle[] {
  return closes.map((close, index) => ({
    openTime: new Date(START + index * DAY),
    closeTime: new Date(START + (index + 1) * DAY - 1),
    open: opens[index],
    high: Math.max(opens[index], close),
    low: Math.min(opens[index], close),
    close,
    volume: 1,
  }));
}

/** Asks for one target after each close. */
function follow(targets: Array<number | PositionTarget>): Strategy {
  return {
    name: "Targets",
    minimumCandles: 1,
    analyze(candles) {
      const target = targets[candles.length - 1] ?? 0;
      return {
        action: "HOLD",
        reason: "Target",
        target: typeof target === "number" ? { exposure: target, tolerance: 0 } : target,
      };
    },
  };
}

const free = { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0, maxDailyLoss: 1, maxDrawdown: 1 };
const run = (closes: number[], targets: Array<number | PositionTarget>, extra = {}) =>
  runBacktestEngine({ candles: toCandles(closes), strategy: follow(targets), config: free, ...extra });

describe("target positions", () => {
  test("build, reduce, and close a position at the next open", () => {
    const { fills, trades, finalPortfolio } = run([100, 100, 200, 200, 200], [0.2, 0.5, 0.25, 0]);
    expect(fills.map(({ action, quantity }) => [action, quantity])).toEqual([
      ["BUY", 2],
      // Equity is 1,200 at 200: half of it is 3 coins.
      ["BUY", 1],
      ["SELL", 1.5],
      ["SELL", 1.5],
    ]);
    expect(fills[0].candleOpenTime).toEqual(new Date(START + DAY));
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ quantity: 3, exitPrice: 200 });
    expect(trades[0].entryPrice).toBeCloseTo(400 / 3);
    expect(trades[0].pnl).toBeCloseTo(200);
    expect(finalPortfolio.equity).toBeCloseTo(1200);
  });

  test("every partial fill pays its fee and slippage, and cash never goes below zero", () => {
    const config = { ...free, feeRate: 0.002, slippageRate: 0.001 };
    const result = run([100, 100, 100, 100, 100], [1, 0.5, 1, 0], { config });
    const cash = result.fills.reduce(
      (sum, { action, executionPrice, quantity, fee }) =>
        sum + (action === "BUY" ? -1 : 1) * executionPrice * quantity - fee,
      1000,
    );
    expect(result.fills.map(({ executionPrice }) => executionPrice)).toEqual(
      [100.1, 99.9, 100.1, 99.9].map((price) => expect.closeTo(price, 9)),
    );
    expect(result.finalPortfolio.equity).toBeCloseTo(cash, 9);
    expect(result.trades[0].pnl).toBeCloseTo(cash - 1000, 9);
    expect(cash).toBeLessThan(1000);
  });

  test("small differences stay within the tolerance", () => {
    const target = { exposure: 0.5, tolerance: 0.2 };
    // At 130, 650 is held and 575 wanted: 13% away. At 180, 900 and 700: 29% away.
    expect(run([100, 100, 130, 130], [target, target, target]).fills.filter(({ reason }) => reason === "Target")).toHaveLength(1);
    expect(run([100, 100, 180, 180], [target, target, target]).fills.filter(({ reason }) => reason === "Target")).toHaveLength(2);
  });

  test("order rules skip a small change but never a full exit", () => {
    const rules = { tickSize: 0.01, stepSize: 0.01, minQuantity: 0.01, maxQuantity: 1000, minNotional: 50 };
    const result = run([100, 100, 100, 10, 10], [0.1, 0.12, 0.1, 0], { rules });
    expect(result.rejectedEntries).toBe(1);
    expect(result.fills.map(({ action, quantity }) => [action, quantity])).toEqual([
      ["BUY", 1],
      // Worth 10, below the minimum of 50.
      ["SELL", 1],
    ]);
    expect(result.finalPortfolio.assetQuantity).toBe(0);
  });

  test("risk limits close the position and stop new buying", () => {
    const config = { ...free, maxDrawdown: 0.1 };
    const result = run([100, 100, 80, 80, 80], [1, 1, 1, 1], { config });
    expect(result.riskLockedAt).not.toBeNull();
    expect(result.fills.filter(({ action }) => action === "BUY")).toHaveLength(1);
    // The price gapped past the limit, so the exit fills at the open.
    expect(result.finalPortfolio.equity).toBeCloseTo(800);
  });

  test("Futures and impossible targets are refused", () => {
    expect(() => run([100, 100, 100], [1.1])).toThrow("Invalid target position");
    const account = createPaperAccountState({
      id: "futures",
      marketType: "USD_M_FUTURES",
      initialCapital: 1000,
      feeRate: 0,
      slippageRate: 0,
      startTime: new Date(START),
    });
    const [candle] = toCandles([100]);
    const hour = { ...candle, closeTime: new Date(START + DAY / 24 - 1) };
    expect(() => processPaperCandle(account, [hour], hour, follow([0.5]), 0)).toThrow("Spot only");
  });
});

/** The paper's formulas written out directly, without the rolling shortcut. */
function trendDaysByFormula(closes: number[], window: number): boolean[] {
  const result: boolean[] = [];
  let stop = -Infinity;
  for (let day = 0; day < closes.length; day++) {
    const range = day >= window - 1 ? closes.slice(day - window + 1, day + 1) : null;
    const before = result[day - 1] ?? false;
    const isIn: boolean = range !== null && (closes[day] === Math.max(...range) || (before && closes[day] > stop));
    result.push(isIn);
    if (range) {
      const middle = (Math.max(...range) + Math.min(...range)) / 2;
      stop = before && isIn ? Math.max(stop, middle) : middle;
    }
  }
  return result;
}

describe("trend ensemble", () => {
  const random = Array.from({ length: 700 }, (_, day) => 100 * Math.exp(day / 500 + Math.sin(day / 40) + Math.sin(day * 12.9898) * 0.08));

  test("enters at the highest close, and its stop never falls", () => {
    // The stop reaches 19 after the close at 18. The middle then falls to 18.75, but 18.9 still leaves.
    expect(findTrendDays([10, 12, 20, 19, 18, 19.5, 18.9], 3)).toEqual([
      false, false, true, true, true, true, false,
    ]);
  });

  test.each([5, 20, 90, 360])("window %i matches the paper's formulas", (window) => {
    const days = findTrendDays(random, window);
    expect(days).toEqual(trendDaysByFormula(random, window));
    expect(new Set(days).size).toBe(2);
  });

  test("does not look ahead", () => {
    expect(findTrendDays(random.slice(0, 500), 60)).toEqual(findTrendDays(random, 60).slice(0, 500));
  });

  test("sizes the position by the share of windows and the volatility", () => {
    const strategy = createTrendEnsembleStrategy([5, 10, 360]);
    // Daily moves alternate between +3% and -1%: 2% around their mean.
    const closes = [100];
    for (let day = 1; day <= 101; day++) {
      closes.push(closes[day - 1] * (day % 2 ? 1.03 : 0.99));
    }
    const { target } = strategy.analyze(toCandles(closes));
    // The 360-day window has too little history and stays out.
    expect(target?.exposure).toBeCloseTo((2 / 3) * (0.25 / (0.02 * Math.sqrt(365))), 9);
    expect(target?.tolerance).toBe(0.2);
    expect(strategy.analyze(toCandles(closes.slice(0, 90))).target).toBeUndefined();
  });
});
