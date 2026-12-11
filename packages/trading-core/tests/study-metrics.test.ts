/**
 * What: Tests the standard trade metrics, the multiple-testing bar, and signal-only runs.
 * Why: Every study from 12 on reports and judges with these, so they must be right.
 */
import { describe, expect, test } from "vitest";
import type { Candle, Strategy } from "../src/backtesting/backtest.types.js";
import { defaultBacktestConfig, signalOnly } from "../src/backtesting/backtest.config.js";
import { backtestRiskConfig } from "../src/backtesting/backtest-engine.js";
import {
  deflatedSharpe,
  describeReturns,
  expectedMaxSharpe,
  inverseNormalCdf,
  normalCdf,
} from "../src/backtesting/multiple-testing.js";
import { summarizeTrades, summarizeTradesBySide } from "../src/backtesting/trade-metrics.js";
import { createPaperAccountState, processPaperCandle } from "../src/paper/paper-trading.engine.js";

describe("summarizeTrades", () => {
  test("computes every metric from the trades", () => {
    const metrics = summarizeTrades([30, -10, -10, 20, 0, -20].map((pnl) => ({ pnl })));
    expect(metrics).toEqual({
      trades: 6,
      wins: 2,
      losses: 3,
      winRate: 2 / 6,
      netProfit: 10,
      grossProfit: 50,
      grossLoss: 40,
      profitFactor: 1.25,
      averageWin: 25,
      averageLoss: 40 / 3,
      payoff: 25 / (40 / 3),
      expectancy: 10 / 6,
      withoutBestFive: -40,
    });
  });

  test("gives null where a ratio has nothing to divide", () => {
    expect(summarizeTrades([])).toMatchObject({ trades: 0, winRate: null, profitFactor: null, expectancy: null, payoff: null });
    expect(summarizeTrades([{ pnl: 5 }])).toMatchObject({ profitFactor: null, averageLoss: null, payoff: null, withoutBestFive: 0 });
    expect(() => summarizeTrades([{ pnl: Number.NaN }])).toThrow();
  });

  test("splits by side", () => {
    const sides = summarizeTradesBySide([
      { pnl: 10, side: "LONG" },
      { pnl: -4, side: "SHORT" },
      { pnl: 2, side: "LONG" },
    ]);
    expect(sides.all.netProfit).toBe(8);
    expect(sides.long).toMatchObject({ trades: 2, netProfit: 12 });
    expect(sides.short).toMatchObject({ trades: 1, netProfit: -4 });
  });
});

describe("multiple testing", () => {
  test("normal distribution and its inverse", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 6);
    expect(inverseNormalCdf(0.975)).toBeCloseTo(1.959964, 5);
    expect(inverseNormalCdf(0.001)).toBeCloseTo(-3.090232, 5);
    expect(() => inverseNormalCdf(1)).toThrow();
  });

  test("the best of many tries looks good by luck alone", () => {
    expect(expectedMaxSharpe(1, 1)).toBe(0);
    // Bailey and López de Prado (2014), figure 1: about 2.53 for 100 trials, 3.26 for 1,000.
    expect(expectedMaxSharpe(100, 1)).toBeCloseTo(2.53, 1);
    expect(expectedMaxSharpe(1000, 1)).toBeCloseTo(3.26, 1);
    expect(expectedMaxSharpe(56, 0.5)).toBeGreaterThan(expectedMaxSharpe(10, 0.5));
  });

  test("the deflated Sharpe ratio falls as trials rise", () => {
    const sample = { sharpe: 0.1, observations: 730, skewness: 0, kurtosis: 3 };
    const one = deflatedSharpe(sample, 1, 0.05);
    const many = deflatedSharpe(sample, 56, 0.05);
    expect(one).toBeGreaterThan(0.99);
    expect(many).toBeLessThan(one);
    // A Sharpe equal to the luck benchmark is a coin flip.
    const even = { ...sample, sharpe: expectedMaxSharpe(56, 0.05) };
    expect(deflatedSharpe(even, 56, 0.05)).toBeCloseTo(0.5, 6);
  });

  test("describes returns", () => {
    const shape = describeReturns([0.01, -0.02, 0.03, 0.0, 0.01]);
    expect(shape.observations).toBe(5);
    expect(shape.sharpe).toBeCloseTo(0.006 / Math.sqrt(0.000264), 6);
    expect(() => describeReturns([1, 1, 1])).toThrow();
  });
});

describe("signal-only runs", () => {
  test("turn off the daily limit and the drawdown lock, and nothing else", () => {
    const config = signalOnly(defaultBacktestConfig);
    expect(config).toEqual({ ...defaultBacktestConfig, maxDailyLoss: 1, maxDrawdown: 1 });
    expect(() => backtestRiskConfig(config)).not.toThrow();
  });

  test("an account far below its peak still enters", () => {
    const candle: Candle = {
      openTime: new Date("2026-01-01T01:00:00Z"),
      closeTime: new Date("2026-01-01T01:59:59.999Z"),
      open: 100, high: 100, low: 100, close: 100, volume: 1,
    };
    const hold: Strategy = { name: "Hold", minimumCandles: 1, analyze: () => ({ action: "HOLD", reason: "Hold" }) };
    const account = {
      ...createPaperAccountState({
        id: "signal", marketType: "SPOT", initialCapital: 1000, feeRate: 0, slippageRate: 0,
        startTime: new Date("2026-01-01T00:00:00Z"),
      }),
      peakEquity: 3000,
      pendingAction: "BUY" as const,
      pendingReason: "Signal",
      pendingStopLoss: 97,
    };
    const run = (config = defaultBacktestConfig) =>
      processPaperCandle(account, [candle], candle, hold, undefined, true, backtestRiskConfig(config));
    expect(run().skippedOrder?.code).toBe("DRAWDOWN_LIMIT");
    expect(run(signalOnly(defaultBacktestConfig)).trades).toHaveLength(1);
  });
});
