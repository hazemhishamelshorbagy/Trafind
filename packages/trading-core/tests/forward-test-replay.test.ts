/**
 * What: Tests the replay of forward test 1: each account's first hour, Monday's fills from the
 * Sunday ranking, the portfolio's daily value, and new listings with the limit of 20 open.
 * Why: The decision uses the replay, and it must open what the live accounts open.
 */
import { describe, expect, test } from "vitest";
import type { Candle } from "../src/backtesting/backtest.types.js";
import { FORWARD_TEST_FEE_RATE } from "../src/paper/forward-test.js";
import {
  getForwardTestConfig,
  replayNewListings,
  replayWeeklyLongShort,
  type ReplayMarket,
} from "../src/paper/forward-test-replay.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONDAY = Date.UTC(2026, 11, 14);

/** Hourly candles in [from, to) whose price grows by `growth` each day. */
function hourly(from: number, to: number, growth: number): Candle[] {
  const candles: Candle[] = [];
  for (let time = from; time < to; time += HOUR) {
    const price = 100 * (1 + growth) ** Math.floor((time - from) / DAY);
    candles.push({ openTime: new Date(time), closeTime: new Date(time + HOUR - 1), open: price, high: price, low: price, close: price, volume: 1 });
  }
  return candles;
}

/** No funding cost, with an event at every 8-hour mark, which the engine requires. */
const market = (candles: Candle[]): ReplayMarket => ({
  hourly: candles,
  funding: new Map(candles.filter(({ openTime }) => openTime.getTime() % (8 * HOUR) === 0).map(({ openTime }) => [openTime.getTime(), 0])),
});

describe("weekly long-short replay", () => {
  const coins = Array.from({ length: 8 }, (_, index) => `C${index}USDT`);
  const markets = new Map(coins.map((symbol, index) => [symbol, market(hourly(MONDAY - 30 * DAY, MONDAY + 3 * WEEK, (index - 4) / 100))]));

  test("costs follow the rules", () => {
    expect(getForwardTestConfig(1)).toMatchObject({ initialCapital: 1000, feeRate: FORWARD_TEST_FEE_RATE, slippageRate: 0.0005, riskPerTrade: 1 });
    expect(getForwardTestConfig(2)).toMatchObject({ feeRate: 2 * FORWARD_TEST_FEE_RATE, slippageRate: 0.001 });
  });

  test("accounts start at the Sunday's last hour and fill at Monday's open", () => {
    const replay = replayWeeklyLongShort({
      startsAt: new Date(MONDAY),
      through: MONDAY + WEEK,
      choices: [{ chosenAt: new Date(MONDAY), symbols: coins }],
      markets,
      config: getForwardTestConfig(1),
    });
    expect(replay.capital).toBe(8000);
    expect(replay.accounts.every(({ from }) => from === MONDAY - HOUR)).toBe(true);
    const firstFills = Object.fromEntries(
      replay.accounts.map(({ symbol, result }) => [symbol, result!.fills.find(({ action }) => action !== "FUNDING")]),
    );
    expect(Object.values(firstFills).every((fill) => fill?.candleOpenTime.getTime() === MONDAY)).toBe(true);
    expect(coins.map((symbol) => firstFills[symbol]!.action)).toEqual(["SELL", "SELL", "SELL", "SELL", "BUY", "BUY", "BUY", "BUY"]);
    // The value at the Sunday close before the start, then at each day's close.
    expect(replay.curve.map(({ time }) => time)).toEqual(Array.from({ length: 8 }, (_, day) => MONDAY - 1 + day * DAY));
    expect(replay.curve[0].equity).toBe(8000);
    // Flat prices within a day, so only costs move the first day.
    expect(replay.curve[1].equity).toBeLessThan(8000);
  });

  test("a coin first chosen later starts at its own choice", () => {
    const later = new Map([...markets, ["NEWUSDT", market(hourly(MONDAY - 30 * DAY, MONDAY + 3 * WEEK, 0.05))]]);
    const replay = replayWeeklyLongShort({
      startsAt: new Date(MONDAY),
      through: MONDAY + 3 * WEEK,
      choices: [
        { chosenAt: new Date(MONDAY), symbols: coins },
        { chosenAt: new Date(MONDAY + 2 * WEEK), symbols: [...coins.slice(1), "NEWUSDT"] },
      ],
      markets: later,
      config: getForwardTestConfig(2),
    });
    const added = replay.accounts.find(({ symbol }) => symbol === "NEWUSDT")!;
    expect(added.from).toBe(MONDAY + 2 * WEEK - HOUR);
    expect(added.result!.fills[0]).toMatchObject({ action: "BUY", candleOpenTime: new Date(MONDAY + 2 * WEEK) });
    expect(replay.accounts.filter(({ symbol }) => symbol === "C1USDT")).toHaveLength(1);
  });
});

describe("new listing replay", () => {
  const listed = (symbol: string, day: number, underlyingType = "COIN") => ({ symbol, underlyingType, onboardAt: new Date(day + 9 * HOUR) });

  test("sells at the entry hour and skips while 20 are open", () => {
    const contracts = [
      ...Array.from({ length: 20 }, (_, index) => listed(`N${String(index).padStart(2, "0")}USDT`, MONDAY)),
      listed("LATEUSDT", MONDAY + DAY),
      listed("SHAREUSDT", MONDAY, "EQUITY"),
      listed("OLDUSDT", MONDAY - DAY),
    ];
    const markets = new Map(contracts.map(({ symbol }) => [symbol, market(hourly(MONDAY, MONDAY + 5 * DAY, -0.01))]));
    const replay = replayNewListings({ startsAt: new Date(MONDAY), through: MONDAY + 5 * DAY, contracts, markets, config: getForwardTestConfig(1) });
    expect(replay.map(({ symbol }) => symbol)).toEqual([...contracts.slice(0, 20).map(({ symbol }) => symbol), "LATEUSDT"]);
    expect(replay[0]).toMatchObject({ entry: MONDAY + 2 * DAY, from: MONDAY + 2 * DAY - HOUR, skipped: false });
    expect(replay[0].result!.fills[0]).toMatchObject({ action: "SELL", candleOpenTime: new Date(MONDAY + 2 * DAY) });
    expect(replay[20]).toMatchObject({ symbol: "LATEUSDT", skipped: true, result: null });
  });

  test("a position stopped before the next entry frees its place", () => {
    const contracts = [...Array.from({ length: 20 }, (_, index) => listed(`N${String(index).padStart(2, "0")}USDT`, MONDAY)), listed("LATEUSDT", MONDAY + DAY)];
    const rising = hourly(MONDAY, MONDAY + 5 * DAY, 0).map((candle) =>
      candle.openTime.getTime() >= MONDAY + 2 * DAY + 5 * HOUR ? { ...candle, open: 185, high: 185, low: 185, close: 185 } : candle,
    );
    const markets = new Map(contracts.map(({ symbol }, index) => [symbol, market(index === 0 ? rising : hourly(MONDAY, MONDAY + 5 * DAY, 0))]));
    const replay = replayNewListings({ startsAt: new Date(MONDAY), through: MONDAY + 5 * DAY, contracts, markets, config: getForwardTestConfig(1) });
    expect(replay[0].result!.trades[0].exitReason).toBe("STOP_LOSS");
    expect(replay[20]).toMatchObject({ symbol: "LATEUSDT", skipped: false });
  });

  test("nothing is replayed before the entry hour starts", () => {
    const contracts = [listed("NEWUSDT", MONDAY)];
    const markets = new Map([["NEWUSDT", market(hourly(MONDAY, MONDAY + 5 * DAY, 0))]]);
    expect(replayNewListings({ startsAt: new Date(MONDAY), through: MONDAY + 2 * DAY - 1, contracts, markets, config: getForwardTestConfig(1) })).toEqual([]);
  });
});
