/**
 * What: Tests study 8's weekly ranking and its hourly Futures strategy.
 * Why: A wrong side or a day too early would turn the study's result into fiction.
 */
import { describe, expect, test } from "vitest";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle } from "../src/backtesting/backtest.types.js";
import { getAvailableStrategies } from "../src/strategies/strategy-registry.js";
import {
  createWeeklyLongShortStrategy,
  getHoldDays,
  rankWeeklyLongShort,
  WEEKLY_LONG_SHORT,
} from "../src/strategies/weekly-long-short.strategy.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// A Monday.
const START = Date.UTC(2025, 0, 6);

function toCandles(closes: number[], length = DAY): Candle[] {
  return closes.map((close, index) => {
    const open = closes[Math.max(0, index - 1)];
    return {
      openTime: new Date(START + index * length),
      closeTime: new Date(START + (index + 1) * length - 1),
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: 1,
    };
  });
}

const grow = (rate: number, days = 60) => Array.from({ length: days }, (_, day) => 100 * (1 + rate) ** day);
const rates = [0.02, 0.01, 0.005, 0.003, 0.001, -0.001, -0.004, -0.008, -0.012, -0.02];
const coins = new Map(rates.map((rate, index) => [String.fromCharCode(65 + index), toCandles(grow(rate))]));

describe("weekly long-short ranking", () => {
  test("buys the four strongest and sells the four weakest, on Sundays only", () => {
    const sides = rankWeeklyLongShort(coins);
    const times = [...sides.keys()];
    expect(times.every((time) => new Date(time).getUTCDay() === 0)).toBe(true);
    // Day 21 is the first with 21 days of history; the next Sunday closes day 27.
    expect(times[0]).toBe(START + 28 * DAY - 1);
    expect(Object.fromEntries(sides.get(times[0])!)).toEqual({
      A: "LONG", B: "LONG", C: "LONG", D: "LONG", G: "SHORT", H: "SHORT", I: "SHORT", J: "SHORT",
    });
  });

  test("with the trend filter, a falling coin is never bought and a rising one never sold", () => {
    // C, D and E rise; F to J fall, so F is fourth best but not bought.
    const fewer = new Map([...coins].filter(([coin]) => coin !== "A" && coin !== "B"));
    const sides = rankWeeklyLongShort(fewer, { ...WEEKLY_LONG_SHORT, onlyWithTrend: true });
    expect(Object.fromEntries([...sides.values()][0])).toEqual({ C: "LONG", D: "LONG", E: "LONG", G: "SHORT", H: "SHORT", I: "SHORT", J: "SHORT" });
    expect(rankWeeklyLongShort(new Map([...coins].slice(0, 7))).size).toBe(0);
  });
});

describe("weekly long-short strategy", () => {
  test("shorts at Monday's first open, pays funding, and covers when the coin leaves", () => {
    const sunday = START + 28 * DAY - 1;
    const sides = new Map([
      [sunday, new Map([["J", "SHORT" as const]])],
      [sunday + 7 * DAY, new Map()],
    ]);
    const prices = Array.from({ length: 44 * 24 }, (_, hour) => (hour < 28 * 24 ? 100 : 100 - (hour - 28 * 24) / 24));
    const hourly = toCandles(prices, HOUR);
    const monday = START + 28 * DAY;
    const result = runBacktestEngine({
      candles: hourly,
      strategy: createWeeklyLongShortStrategy("J", sides),
      config: { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0, riskPerTrade: 1, maxDailyLoss: 1, maxDrawdown: 1 },
      // A rate at every 8-hour event while it is open; only one is not zero.
      futures: {
        fundingRates: new Map(
          Array.from({ length: 60 }, (_, event) => [START + event * 8 * HOUR + 27 * DAY, event === 4 ? 0.001 : 0] as [number, number]),
        ),
      },
    });
    expect(result.trades).toHaveLength(1);
    const [trade] = result.trades;
    expect(trade).toMatchObject({ side: "SHORT", entryPrice: 100 });
    expect(trade.entryTime.getTime()).toBe(monday);
    // The next Sunday's empty ranking closes it at the following Monday's open.
    expect(trade.exitTime.getTime()).toBe(monday + 7 * DAY);
    // A short receives positive funding.
    expect(trade.funding).toBeGreaterThan(0);
    expect(trade.pnl).toBeGreaterThan(0);
  });

  test("is not offered to paper accounts", () => {
    expect(getAvailableStrategies()).not.toContain("Weekly long-short");
  });
});

describe("study 10: reversal and daily ranking", () => {
  test("reversal buys the four weakest and sells the four strongest", () => {
    const sides = rankWeeklyLongShort(coins, { ...WEEKLY_LONG_SHORT, lookback: 7, reversal: true });
    const first = [...sides.keys()][0];
    // Day 7 is the first with 7 days of history; the first Sunday after it closes day 13.
    expect(first).toBe(START + 14 * DAY - 1);
    expect(Object.fromEntries(sides.get(first)!)).toEqual({
      A: "SHORT", B: "SHORT", C: "SHORT", D: "SHORT", G: "LONG", H: "LONG", I: "LONG", J: "LONG",
    });
  });

  test("a daily ranking happens at every daily close with enough history", () => {
    const settings = { ...WEEKLY_LONG_SHORT, lookback: 1, reversal: true, daily: true };
    const times = [...rankWeeklyLongShort(coins, settings).keys()];
    expect(times[0]).toBe(START + 2 * DAY - 1);
    expect(times).toHaveLength(59);
    expect(times.slice(1).every((time, index) => time - times[index] === DAY)).toBe(true);
    expect(getHoldDays(settings)).toBe(1);
    expect(getHoldDays(WEEKLY_LONG_SHORT)).toBe(7);
  });

  test("the trend filter is refused with the reversal", () => {
    expect(() => rankWeeklyLongShort(coins, { ...WEEKLY_LONG_SHORT, reversal: true, onlyWithTrend: true })).toThrow();
  });

  test("a daily ranking's side lasts one day, then the position closes", () => {
    const close = START + 2 * DAY - 1;
    const sides = new Map([[close, new Map([["J", "LONG" as const]])]]);
    const hourly = toCandles(Array.from({ length: 5 * 24 }, () => 100), HOUR);
    const result = runBacktestEngine({
      candles: hourly,
      strategy: createWeeklyLongShortStrategy("J", sides, { holdDays: 1, reversal: true }),
      config: { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0, riskPerTrade: 1, maxDailyLoss: 1, maxDrawdown: 1 },
      futures: { fundingRates: new Map(Array.from({ length: 15 }, (_, event) => [START + event * 8 * HOUR, 0] as [number, number])) },
    });
    expect(result.trades).toHaveLength(1);
    const [trade] = result.trades;
    expect(trade.side).toBe("LONG");
    expect(trade.entryTime.getTime()).toBe(close + 1);
    expect(trade.exitTime.getTime()).toBe(close + 1 + DAY);
  });
});
