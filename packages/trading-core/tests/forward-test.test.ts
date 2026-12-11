/**
 * What: Tests forward test 1: no re-entry after a stop, selling new contracts, and the coins chosen.
 * Why: These run a live paper portfolio; a day too early or a reopened stop would change the test.
 */
import { describe, expect, test } from "vitest";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle } from "../src/backtesting/backtest.types.js";
import { chooseLongShortUniverse, isCoinContract } from "../src/config/futures-universe.js";
import {
  createNewListingShortStrategy,
  getNewListingEntry,
  mayOpenNewListing,
} from "../src/strategies/new-listing-short.strategy.js";
import { createWeeklyLongShortStrategy } from "../src/strategies/weekly-long-short.strategy.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// A Monday.
const START = Date.UTC(2027, 0, 4);
const free = { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0, riskPerTrade: 1, maxDailyLoss: 1, maxDrawdown: 1 };

function hourly(prices: number[], wick: (hour: number) => { high?: number; low?: number } = () => ({})): Candle[] {
  return prices.map((close, hour) => {
    const open = prices[Math.max(0, hour - 1)];
    const { high, low } = wick(hour);
    return {
      openTime: new Date(START + hour * HOUR),
      closeTime: new Date(START + (hour + 1) * HOUR - 1),
      open,
      high: high ?? Math.max(open, close),
      low: low ?? Math.min(open, close),
      close,
      volume: 1,
    };
  });
}
// Funding of zero at every 8-hour event, as the engine needs a rate while a position is open.
const noFunding = new Map(Array.from({ length: 200 }, (_, event) => [START + event * 8 * HOUR, 0] as [number, number]));

describe("weekly long-short with no re-entry after a stop", () => {
  // Sundays close at the end of day 6 and day 13; LONG both weeks.
  const sunday1 = START + 7 * DAY - 1;
  const sunday2 = START + 14 * DAY - 1;
  const sides = new Map([[sunday1, new Map([["X", "LONG" as const]])], [sunday2, new Map([["X", "LONG" as const]])]]);
  // 100 until Sunday; a crash to 40 on Tuesday of the next week; back to 100 after.
  const crash = 7 * 24 + 36;
  const prices = Array.from({ length: 22 * 24 }, (_, hour) => (hour === crash ? 40 : 100));
  const candles = hourly(prices);
  const run = (outAfterStop: boolean) =>
    runBacktestEngine({ candles, strategy: createWeeklyLongShortStrategy("X", sides, { outAfterStop }), config: free, futures: { fundingRates: noFunding } });

  test("study 8 reopened an hour after the stop", () => {
    const trades = run(false).trades;
    expect(trades[0].exitReason).toBe("STOP_LOSS");
    expect(trades[1].entryTime.getTime()).toBe(START + (crash + 1) * HOUR);
  });

  test("forward test 1 stays out until the next ranking, then enters at Monday's open", () => {
    const trades = run(true).trades;
    expect(trades[0]).toMatchObject({ side: "LONG", exitReason: "STOP_LOSS", exitPrice: 50 });
    expect(trades[0].entryTime.getTime()).toBe(START + 7 * DAY);
    expect(trades[1].entryTime.getTime()).toBe(START + 14 * DAY);
  });
});

describe("selling new contracts", () => {
  const listedDay = START;
  const entry = getNewListingEntry(listedDay);

  test("sells after the first full day, with the stop 80% above, and covers after 90 days", () => {
    const prices = Array.from({ length: 95 * 24 }, (_, hour) => (hour < 48 ? 100 : 50));
    const result = runBacktestEngine({
      candles: hourly(prices),
      strategy: createNewListingShortStrategy(listedDay),
      config: free,
      futures: { fundingRates: new Map(Array.from({ length: 300 }, (_, event) => [START + event * 8 * HOUR, 0] as [number, number])) },
    });
    expect(result.trades).toHaveLength(1);
    const [trade] = result.trades;
    expect(trade).toMatchObject({ side: "SHORT", entryPrice: 100, exitReason: "STRATEGY_EXIT" });
    expect(trade.entryTime.getTime()).toBe(entry);
    expect(trade.exitTime.getTime()).toBe(entry + 90 * DAY);
    expect(trade.pnl).toBeGreaterThan(0);
  });

  test("a stopped short is not reopened", () => {
    const pump = 60;
    const prices = Array.from({ length: 10 * 24 }, (_, hour) => (hour === pump ? 200 : 100));
    const result = runBacktestEngine({
      candles: hourly(prices),
      strategy: createNewListingShortStrategy(listedDay),
      config: free,
      futures: { fundingRates: noFunding },
    });
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({ exitReason: "STOP_LOSS", exitPrice: 180 });
  });

  test("the limit of 20 open positions", () => {
    expect(mayOpenNewListing(19)).toBe(true);
    expect(mayOpenNewListing(20)).toBe(false);
    expect(() => getNewListingEntry(listedDay + HOUR)).toThrow();
  });
});

describe("choosing the coins", () => {
  test("leaves out stablecoins, leveraged tokens and contracts that follow shares", () => {
    expect(isCoinContract("SOLUSDT")).toBe(true);
    expect(isCoinContract("1000PEPEUSDT")).toBe(true);
    expect(isCoinContract("USDCUSDT")).toBe(false);
    expect(isCoinContract("BTCUPUSDT")).toBe(false);
    expect(isCoinContract("CRCLUSDT", "EQUITY")).toBe(false);
    expect(isCoinContract("SOLUSDC")).toBe(false);
  });

  test("takes the highest median volume of the last 30 days among contracts with 90 days", () => {
    const days = (volume: number, count = 120) => Array.from({ length: count }, (_, day) => (day < count - 30 ? 1e12 : volume));
    const candidates = Array.from({ length: 25 }, (_, index) => ({ symbol: `C${String(index).padStart(2, "0")}USDT`, dailyVolumes: days(index), tradingDays: 120 }));
    candidates.push({ symbol: "NEWUSDT", dailyVolumes: days(1e9, 40), tradingDays: 40 });
    const chosen = chooseLongShortUniverse(candidates).map(({ symbol }) => symbol);
    expect(chosen).toHaveLength(20);
    expect(chosen[0]).toBe("C24USDT");
    expect(chosen).not.toContain("NEWUSDT");
    expect(chosen).not.toContain("C04USDT");
  });
});

describe("no re-entry when the replay starts on Monday", () => {
  test("enters in the first hour and stays out after the stop", () => {
    const sunday = START - 1;
    const sides = new Map([[sunday, new Map([["X", "SHORT" as const]])]]);
    const pump = 30;
    const prices = Array.from({ length: 6 * 24 }, (_, hour) => (hour === pump ? 200 : 100));
    const result = runBacktestEngine({
      candles: hourly(prices),
      strategy: createWeeklyLongShortStrategy("X", sides, { outAfterStop: true }),
      config: free,
      futures: { fundingRates: noFunding },
    });
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({ side: "SHORT", exitReason: "STOP_LOSS", exitPrice: 150 });
  });
});
