/**
 * What: Tests backtest request rules per timeframe and the warm-up count.
 * Why: Misaligned ranges or warm-up across a gap would give wrong results.
 */
import { describe, expect, test } from "vitest";
import {
  countWarmupCandles,
  requireCompleteCandles,
  requireCompleteFunding,
} from "../controllers/backtest.controller.js";
import { backtestRequestSchema, MAX_BACKTEST_CANDLES } from "../schemas/backtest.schema.js";
import { intervalDurationMs, type CandleIntervalName } from "@trafind/trading-core";

const START = Date.UTC(2024, 0, 1);

function request(interval: CandleIntervalName | undefined, candles: number, offsetMs = 0) {
  const duration = intervalDurationMs(interval ?? "1h");
  return backtestRequestSchema.safeParse({
    ...(interval ? { interval } : {}),
    startTime: new Date(START + offsetMs).toISOString(),
    endTimeExclusive: new Date(START + offsetMs + candles * duration).toISOString(),
  });
}

describe("backtest request", () => {
  test("defaults to 1h", () => {
    expect(request(undefined, 201).data?.interval).toBe("1h");
  });

  test.each(["15m", "1h", "4h", "1d"] as const)("limits the %s range by candles", (interval) => {
    expect(request(interval, 200).success).toBe(false);
    expect(request(interval, 201).success).toBe(true);
    expect(request(interval, MAX_BACKTEST_CANDLES).success).toBe(true);
    expect(request(interval, MAX_BACKTEST_CANDLES + 1).success).toBe(false);
  });

  test("requires times that open a candle of that timeframe", () => {
    const quarter = 15 * 60_000;
    expect(request("15m", 300, quarter).success).toBe(true);
    expect(request("1h", 300, quarter).success).toBe(false);
    expect(request("4h", 300, 60 * 60_000).success).toBe(false);
  });

  test("rejects an unknown timeframe", () => {
    expect(
      backtestRequestSchema.safeParse({
        interval: "2h",
        startTime: "2024-01-01T00:00:00Z",
        endTimeExclusive: "2024-03-01T00:00:00Z",
      }).success,
    ).toBe(false);
  });
});

describe("countWarmupCandles", () => {
  const at = (...offsets: number[]) => offsets.map((offset) => new Date(START + offset * 1000));

  test.each([
    ["no earlier candles", at(), 0],
    ["an unbroken run", at(-3, -2, -1), 3],
    ["only the candles after a gap", at(-5, -4, -2, -1), 2],
    ["nothing when the newest is missing", at(-3, -2), 0],
  ])("counts %s", (_name, times, expected) => {
    expect(countWarmupCandles(times, new Date(START), 1000)).toBe(expected);
  });
});

describe("Futures backtest request", () => {
  const futures = (interval: CandleIntervalName, candles: number) =>
    backtestRequestSchema.safeParse({
      marketType: "usdm",
      interval,
      startTime: new Date(START).toISOString(),
      endTimeExclusive: new Date(START + candles * intervalDurationMs(interval)).toISOString(),
    }).success;

  test("is Spot unless asked, and refuses other markets", () => {
    expect(request("1h", 201).data?.marketType).toBe("spot");
    expect(backtestRequestSchema.safeParse({ marketType: "options" }).success).toBe(false);
  });

  test("limits long candles by the hours that are replayed", () => {
    expect(futures("4h", MAX_BACKTEST_CANDLES / 4)).toBe(true);
    expect(futures("4h", MAX_BACKTEST_CANDLES / 4 + 1)).toBe(false);
    expect(futures("1d", 800)).toBe(true);
    expect(futures("1d", 900)).toBe(false);
    expect(futures("15m", MAX_BACKTEST_CANDLES)).toBe(true);
  });
});

describe("stored data for a backtest", () => {
  const hour = intervalDurationMs("1h");
  const start = new Date(START);
  const end = new Date(START + 24 * hour);
  const hourly = Array.from({ length: 24 }, (_, index) => ({ openTime: new Date(START + index * hour) }));
  const funding = (...hours: number[]) => new Map(hours.map((at) => [START + at * hour, 0.0001]));

  test("must have every candle at its own time", () => {
    expect(() => requireCompleteCandles(hourly, start, end, hour)).not.toThrow();
    expect(() => requireCompleteCandles(hourly.slice(1), start, end, hour)).toThrow(/incomplete/);
    expect(() =>
      requireCompleteCandles([...hourly.slice(1), { openTime: end }], start, end, hour),
    ).toThrow(/misaligned/);
  });

  test("must have funding at 00:00, 08:00, and 16:00, and may have more", () => {
    expect(() => requireCompleteFunding(funding(0, 8, 16), start, end)).not.toThrow();
    expect(() => requireCompleteFunding(funding(0, 4, 8, 12, 16, 20), start, end)).not.toThrow();
    expect(() => requireCompleteFunding(funding(0, 16), start, end)).toThrow(/Funding/);
    expect(() =>
      requireCompleteFunding(funding(8, 16), new Date(START + hour / 4), end),
    ).not.toThrow();
  });
});
