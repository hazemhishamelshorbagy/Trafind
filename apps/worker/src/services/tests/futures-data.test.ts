/**
 * What: Tests gap filling, archive time correction, and file reading.
 * Why: A wrong open interest time would let a backtest see the future.
 */
import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import {
  parseOpenInterestFile,
  unzipSingleFile,
  type IndexCandle,
  type OpenInterestRow
} from "../../clients/binance-futures-data.client.js";
import {
  createFuturesDataSync,
  findMissingHours,
  FUTURES_DATA_HISTORY_DAYS,
  restoreMeasurementTimes,
  toPages
} from "../futures-data.service.js";

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 9, 12, 30);

/** A price that keeps moving, so each five minutes is recognisable. */
const priceAt = (time: number) => 100 + 10 * Math.sin(time / (3 * HOUR)) + ((time / FIVE) % 2) * 0.2;
const amountAt = (time: number) => 1000 + (time / FIVE) % 997;

function measured(time: number, printed = time): OpenInterestRow {
  return {
    time: printed,
    openInterest: String(amountAt(time)),
    openInterestValue: String(amountAt(time) * priceAt(time))
  };
}

function candle(openTime: number, duration: number): IndexCandle {
  const price = String(priceAt(openTime));
  return { openTime, closeTime: openTime + duration - 1, open: price, high: price, low: price, close: price };
}

function range(start: number, end: number, step: number): number[] {
  const times: number[] = [];
  for (let time = Math.ceil(start / step) * step; time <= end; time += step) times.push(time);
  return times;
}

/** An exchange whose archive prints times five minutes early on some days. */
function setup(isShifted: (day: number) => boolean = () => false) {
  const index = new Map<string, Set<number>>();
  const openInterest = new Map<number, number>();
  const state = { now: NOW, archiveDays: [] as number[], failApi: false, stop: false };
  const times = (key: string) => index.get(key) ?? index.set(key, new Set()).get(key)!;

  const sync = createFuturesDataSync({
    now: () => new Date(state.now),
    shouldStop: () => state.stop,
    getIndexCandles: async (_symbol, _kind, interval, start, end) => {
      const duration = interval === "1h" ? HOUR : FIVE;
      return range(start, Math.min(end, state.now), duration)
        .slice(0, 1000)
        .map((time) => candle(time, duration));
    },
    getRecentOpenInterest: async (_symbol, start, end) => {
      if (state.failApi) throw new Error("Binance unavailable");
      if (start < state.now - 30 * DAY) throw new Error("startTime is invalid");
      return range(start, end, HOUR).slice(0, 500).map((time) => measured(time));
    },
    getArchivedOpenInterest: async (_symbol, day) => {
      state.archiveDays.push(day);
      const shift = isShifted(day) ? FIVE : 0;
      return range(day, day + DAY - 1, FIVE).map((printed) => measured(printed + shift, printed));
    },
    findIndexTimes: async (_symbol, kind, start, end) =>
      [...times(kind)].filter((t) => t >= +start && t <= +end).map((t) => new Date(t)),
    findOpenInterestTimes: async (_symbol, start, end) =>
      [...openInterest.keys()].filter((t) => t >= +start && t <= +end).map((t) => new Date(t)),
    saveIndexCandles: async (rows) => {
      rows.forEach(({ kind, openTime }) => times(kind).add(+openTime));
      return rows.length;
    },
    saveOpenInterest: async (rows) => {
      rows.forEach(({ time, openInterest: amount }) => openInterest.set(+time, Number(amount)));
      return rows.length;
    }
  });
  const run = async () => {
    const results = [];
    for await (const result of sync("BTCUSDT")) results.push(result);
    return results;
  };
  return { run, state, times, openInterest };
}

describe("createFuturesDataSync", () => {
  test("fills two years, stores no open candle, then checks only recent hours", async () => {
    const { run, state, times, openInterest } = setup();
    expect((await run()).map(({ series, missingHours }) => [series, missingHours])).toEqual([
      ["MARK_PRICE", 0],
      ["PREMIUM_INDEX", 0],
      ["OPEN_INTEREST", 0]
    ]);
    expect(Math.max(...times("MARK_PRICE"))).toBe(Date.UTC(2026, 11, 9, 11));
    expect(Math.max(...openInterest.keys())).toBe(Date.UTC(2026, 11, 9, 12));
    // Daily files also hold the first hours of the first day.
    expect(openInterest.size).toBeGreaterThanOrEqual(FUTURES_DATA_HISTORY_DAYS * 24);

    state.archiveDays = [];
    state.now += HOUR;
    expect((await run()).map(({ saved }) => saved)).toEqual([1, 1, 1]);
    expect(state.archiveDays).toEqual([]);
  });

  test("stores shifted archive values at the time they were measured", async () => {
    const from = Date.UTC(2026, 3, 19);
    const to = Date.UTC(2026, 10, 16);
    const { run, openInterest } = setup((day) => day >= from && day < to);
    const result = (await run())[2];

    for (const [time, amount] of openInterest) {
      expect(amount).toBe(amountAt(time));
    }
    // No file holds the midnight on which the shift began.
    expect(result).toMatchObject({ missingHours: 1, rejectedDays: [] });
    expect(openInterest.has(from)).toBe(false);
  });

  test("a failure affects one series and is retried in full", async () => {
    const { run, state } = setup();
    state.failApi = true;
    expect((await run()).map(({ missingHours }) => missingHours)).toEqual([0, 0, null]);
    state.failApi = false;
    expect((await run())[2].missingHours).toBe(0);
  });

  test("stops between requests on shutdown", async () => {
    const { run, state } = setup();
    state.stop = true;
    expect(await run()).toEqual([]);
  });
});

describe("restoreMeasurementTimes", () => {
  const day = Date.UTC(2026, 0, 5);
  const marks = new Map(range(day, day + DAY, FIVE).map((time) => [time, priceAt(time)]));

  test("rejects values that fit neither time", () => {
    const wrong = range(day, day + DAY - 1, FIVE).map((time) => measured(time + 35 * MINUTE, time));
    expect(restoreMeasurementTimes(wrong, marks)).toBeNull();
    expect(restoreMeasurementTimes(wrong, new Map())).toBeNull();
  });

  test("rejects a day on which the price never moved", () => {
    const flat = new Map([...marks.keys()].map((time) => [time, 100]));
    const rows = [...marks.keys()].map((time) => ({ time, openInterest: "1", openInterestValue: "100" }));
    expect(restoreMeasurementTimes(rows, flat)).toBeNull();
  });
});

test("missing hours are grouped into pages the API accepts", () => {
  const hours = findMissingHours([new Date(2 * HOUR)], 1, 6 * HOUR);
  expect(hours).toEqual([1, 3, 4, 5, 6].map((hour) => hour * HOUR));
  expect(toPages(hours, 3)).toEqual([
    { start: HOUR, end: 3 * HOUR },
    { start: 4 * HOUR, end: 6 * HOUR }
  ]);
});

describe("archive files", () => {
  const csv = [
    "create_time,symbol,sum_open_interest,sum_open_interest_value,count_long_short_ratio",
    "2026-01-05 00:05:00,BTCUSDT,11.5,1150.0,1",
    "2026-01-05 00:00:00,BTCUSDT,10.5,1050.0,1",
    "2026-01-05 00:10:00,BTCUSDT,0,0,"
  ].join("\n");

  function zip(text: string): Buffer {
    const content = Buffer.from(text);
    const packed = deflateRawSync(content);
    const name = Buffer.from("a.csv");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(content), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(content.length, 24);
    entry.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(30 + name.length + packed.length, 16);
    return Buffer.concat([local, name, packed, entry, name, end]);
  }

  test("are unzipped, sorted, and cleaned of empty rows", () => {
    expect(parseOpenInterestFile(unzipSingleFile(zip(csv)), "BTCUSDT")).toEqual([
      { time: Date.UTC(2026, 0, 5), openInterest: "10.5", openInterestValue: "1050.0" },
      { time: Date.UTC(2026, 0, 5, 0, 5), openInterest: "11.5", openInterestValue: "1150.0" }
    ]);
  });

  test("are refused when damaged, renamed, or for another symbol", () => {
    const damaged = zip(csv);
    damaged[damaged.length - 22 - 5 - 46 + 16] ^= 1;
    expect(() => unzipSingleFile(damaged)).toThrow("Invalid Binance archive file");
    expect(() => unzipSingleFile(Buffer.from("not a zip"))).toThrow("Invalid Binance archive file");
    expect(() => parseOpenInterestFile(csv, "ETHUSDT")).toThrow("Invalid open interest file row");
    expect(() => parseOpenInterestFile("a,b\n1,2", "BTCUSDT")).toThrow("Unexpected open interest file");
  });
});
