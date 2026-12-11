/**
 * What: Tests forward test 1's shared rules: the start date, when coins are chosen, the
 * weekly ranking from hourly candles, and which new contracts count.
 * Why: The live portfolio and the replay both use these; a day off would change every trade.
 */
import { describe, expect, test } from "vitest";
import type { Candle } from "../src/backtesting/backtest.types.js";
import {
  buildForwardTestSides,
  getForwardTestEnd,
  getForwardTestStart,
  getListingDay,
  getStartingLastProcessedTime,
  getUniverseChoiceTimes,
  isForwardTestListing,
} from "../src/paper/forward-test.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONDAY = Date.UTC(2026, 11, 14);

describe("dates", () => {
  test("starts on the first Monday from the first run, never before 14 December 2026", () => {
    expect(getForwardTestStart(new Date(Date.UTC(2026, 11, 11, 10)))).toEqual(new Date(MONDAY));
    expect(getForwardTestStart(new Date(Date.UTC(2026, 10, 2)))).toEqual(new Date(MONDAY));
    expect(getForwardTestStart(new Date(MONDAY))).toEqual(new Date(MONDAY));
    expect(getForwardTestStart(new Date(MONDAY + 10 * HOUR))).toEqual(new Date(MONDAY + WEEK));
    expect(getForwardTestStart(new Date(MONDAY + 6 * DAY + 23 * HOUR))).toEqual(new Date(MONDAY + WEEK));
  });

  test("lasts 26 weeks and chooses coins at the start and after 13 weeks", () => {
    const start = new Date(MONDAY);
    expect(getForwardTestEnd(start)).toEqual(new Date(MONDAY + 26 * WEEK));
    expect(getUniverseChoiceTimes(start)).toEqual([new Date(MONDAY), new Date(MONDAY + 13 * WEEK)]);
  });

  test("a new account first processes the hour whose close decides its first order", () => {
    expect(getStartingLastProcessedTime(MONDAY)).toEqual(new Date(MONDAY - 2 * HOUR));
  });
});

/** Hourly candles from `from` for `days`, with a daily close growing by `growth` a day. */
function hourly(from: number, days: number, growth: number): Candle[] {
  return Array.from({ length: days * 24 }, (_, hour) => {
    const price = 100 * (1 + growth) ** Math.floor(hour / 24);
    return {
      openTime: new Date(from + hour * HOUR),
      closeTime: new Date(from + (hour + 1) * HOUR - 1),
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 1,
    };
  });
}

describe("buildForwardTestSides", () => {
  const from = MONDAY - 35 * DAY;
  const coins = Array.from({ length: 10 }, (_, index) => `C${index}USDT`);
  const candles = new Map(coins.map((coin, index) => [coin, hourly(from, 35 + 14 * 7, (index - 5) / 100)]));

  test("ranks from the Sunday before the start: the 4 strongest long and the 4 weakest short", () => {
    const sides = buildForwardTestSides(new Date(MONDAY), [{ chosenAt: new Date(MONDAY), symbols: coins }], candles);
    const times = [...sides.keys()].sort((left, right) => left - right);
    expect(times[0]).toBe(MONDAY - 1);
    expect(Object.fromEntries(sides.get(MONDAY - 1)!)).toEqual({
      C9USDT: "LONG",
      C8USDT: "LONG",
      C7USDT: "LONG",
      C6USDT: "LONG",
      C0USDT: "SHORT",
      C1USDT: "SHORT",
      C2USDT: "SHORT",
      C3USDT: "SHORT",
    });
    // Weekly afterwards; no ranking before the start.
    expect(times[1] - times[0]).toBe(WEEK);
    expect(times.every((time) => time >= MONDAY - 1)).toBe(true);
  });

  test("a later choice ranks only its own coins from its Monday", () => {
    const second = new Date(MONDAY + 2 * WEEK);
    const sides = buildForwardTestSides(
      new Date(MONDAY),
      [
        { chosenAt: new Date(MONDAY), symbols: coins },
        { chosenAt: second, symbols: coins.slice(0, 8) },
      ],
      candles,
    );
    expect(sides.get(MONDAY + WEEK - 1)!.get("C9USDT")).toBe("LONG");
    expect(sides.get(second.getTime() - 1)!.has("C9USDT")).toBe(false);
    expect(sides.get(second.getTime() - 1)!.get("C7USDT")).toBe("LONG");
  });

  test("a day with a missing hour is not a daily close, so that coin is not ranked that Sunday", () => {
    const broken = new Map(candles);
    broken.set("C9USDT", candles.get("C9USDT")!.filter(({ openTime }) => openTime.getTime() !== MONDAY - 5 * HOUR));
    const sides = buildForwardTestSides(new Date(MONDAY), [{ chosenAt: new Date(MONDAY), symbols: coins }], broken);
    expect(sides.get(MONDAY - 1)!.has("C9USDT")).toBe(false);
  });

  test("no ranking decides a week after the test", () => {
    const start = new Date(MONDAY);
    const long = new Map(coins.map((coin, index) => [coin, hourly(from, 35 + 27 * 7, (index - 5) / 100)]));
    const sides = buildForwardTestSides(start, [{ chosenAt: start, symbols: coins }], long);
    const last = Math.max(...sides.keys());
    expect(last).toBe(getForwardTestEnd(start).getTime() - WEEK - 1);
  });
});

describe("new contracts", () => {
  const contract = (onboardAt: number, underlyingType = "COIN", symbol = "NEWUSDT") => ({ symbol, underlyingType, onboardAt: new Date(onboardAt) });

  test("counts coin contracts whose first UTC day is within the test", () => {
    const start = new Date(MONDAY);
    expect(isForwardTestListing(contract(MONDAY + 9 * HOUR), start)).toBe(true);
    expect(isForwardTestListing(contract(MONDAY - HOUR), start)).toBe(false);
    expect(isForwardTestListing(contract(MONDAY + DAY, "EQUITY"), start)).toBe(false);
    expect(isForwardTestListing(contract(MONDAY + DAY, "COIN", "USDCUSDT"), start)).toBe(false);
    expect(isForwardTestListing(contract(getForwardTestEnd(start).getTime()), start)).toBe(false);
    expect(getListingDay(new Date(MONDAY + 9 * HOUR))).toBe(MONDAY);
  });
});
