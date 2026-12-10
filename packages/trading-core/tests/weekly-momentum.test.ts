import { describe, expect, test } from "vitest";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle } from "../src/backtesting/backtest.types.js";
import { createWeeklyMomentumStrategy, rankWeekly, WEEKLY_MOMENTUM } from "../src/strategies/weekly-momentum.strategy.js";
import { getAvailableStrategies } from "../src/strategies/strategy-registry.js";

const DAY = 86_400_000;
// A Monday.
const START = Date.UTC(2025, 0, 6);

function toCandles(closes: number[], start = START): Candle[] {
  return closes.map((close, index) => {
    const open = closes[Math.max(0, index - 1)];
    return {
      openTime: new Date(start + index * DAY),
      closeTime: new Date(start + (index + 1) * DAY - 1),
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: 1,
    };
  });
}

const grow = (rate: number, days = 120) => Array.from({ length: days }, (_, day) => 100 * (1 + rate) ** day);
const free = { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0, maxDailyLoss: 1, maxDrawdown: 1 };

describe("weekly ranking", () => {
  const coins = new Map([
    ["A", toCandles(grow(0.01))],
    ["B", toCandles(grow(0.02))],
    ["C", toCandles(grow(0.005))],
    ["D", toCandles(grow(0.003))],
    ["E", toCandles(grow(0.001))],
    ["F", toCandles(grow(-0.01))],
  ]);

  test("holds the four best rising coins on Sundays only", () => {
    const shares = rankWeekly(coins);
    const times = [...shares.keys()];
    expect(times.every((time) => new Date(time).getUTCDay() === 0)).toBe(true);
    // The first Sunday with 30 days of history is day 34.
    expect(times[0]).toBe(START + 35 * DAY - 1);
    expect([...shares.get(times[0])!]).toEqual([["B", 0.25], ["A", 0.25], ["C", 0.25], ["D", 0.25]]);
  });

  test("leaves a place empty rather than hold a falling coin, and drops a coin that stopped", () => {
    const few = new Map([...coins].filter(([coin]) => coin === "A" || coin === "F"));
    few.set("A", few.get("A")!.slice(0, 60));
    const shares = rankWeekly(few);
    expect([...shares.get(START + 41 * DAY + DAY - 1)!]).toEqual([["A", 0.25]]);
    expect(shares.get(START + 98 * DAY - 1)!.size).toBe(0);
  });

  test("scales a wild coin down to the volatility target", () => {
    const wild = toCandles(grow(0.01).map((price, day) => price * (day % 2 ? 1.1 : 0.95)));
    const share = [...rankWeekly(new Map([["W", wild]]), { ...WEEKLY_MOMENTUM, volatilityTarget: 0.8 }).values()][0].get("W")!;
    expect(share).toBeLessThan(0.25);
    expect(share).toBeGreaterThan(0.25 * 0.8 / 3);
  });
});

test("buys at Monday's open, keeps the coin while it ranks, and sells the Monday after it leaves", () => {
  const candles = toCandles(grow(0.01, 70));
  const sunday = (day: number) => START + (day + 1) * DAY - 1;
  const shares = new Map([
    [sunday(34), new Map([["A", 0.25]])],
    [sunday(41), new Map([["A", 0.25]])],
    [sunday(48), new Map<string, number>()],
  ]);
  const { trades, equityCurve } = runBacktestEngine({
    candles,
    strategy: createWeeklyMomentumStrategy("A", shares),
    config: free,
  });
  expect(trades).toHaveLength(1);
  expect(trades[0].entryTime).toEqual(candles[35].openTime);
  expect(trades[0].exitTime).toEqual(candles[49].openTime);
  // A quarter of the account, grown by the coin.
  const gain = equityCurve.at(-1)!.equity / 1000 - 1;
  expect(gain).toBeCloseTo(0.25 * (candles[49].open / candles[35].open - 1), 2);
});

test("is not offered to paper accounts", () => {
  expect(getAvailableStrategies()).not.toContain("Weekly momentum");
});
