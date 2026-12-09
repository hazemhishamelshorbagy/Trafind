/**
 * What: Tests gap counts, freshness, and the shared result cache.
 * Why: The office tells the user from these whether data can be trusted.
 */
import { describe, expect, test, vi } from "vitest";
import { createPaperAccountSchema } from "../schemas/paper-trading.schema.js";
import { cacheFor, describeCandleSeries } from "../services/data-status.js";

const HOUR = 3_600_000;
const FIRST = Date.UTC(2026, 0, 1);

function describeAt(candles: number, lastHour: number, nowMs: number) {
  return describeCandleSeries(
    {
      symbol: "BTCUSDT",
      marketType: "USD_M_FUTURES",
      interval: "H1",
      candles,
      firstOpenTime: new Date(FIRST),
      lastOpenTime: new Date(FIRST + lastHour * HOUR),
    },
    new Date(nowMs),
  );
}

describe("describeCandleSeries", () => {
  test("counts candles missing between the first and last", () => {
    expect(describeAt(10, 9, FIRST + 10 * HOUR)).toMatchObject({
      marketType: "usdm",
      interval: "1h",
      missingCandles: 0,
    });
    expect(describeAt(7, 9, FIRST + 10 * HOUR).missingCandles).toBe(3);
  });

  test("is stale once the next candle closed more than ten minutes ago", () => {
    const nextClose = FIRST + 11 * HOUR;
    expect(describeAt(10, 9, nextClose + 9 * 60_000).upToDate).toBe(true);
    expect(describeAt(10, 9, nextClose + 11 * 60_000).upToDate).toBe(false);
  });
});

test("cacheFor shares results, expires them, and never keeps a failure", async () => {
  let now = 0;
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("database down"))
    .mockImplementation(async () => now);
  const get = cacheFor(100, load, () => now);

  await expect(get()).rejects.toThrow("database down");
  expect(await Promise.all([get(), get()])).toEqual([0, 0]);
  expect(load).toHaveBeenCalledTimes(2);
  now = 100;
  expect(await get()).toBe(100);
});

test("paper accounts accept any configured symbol and default to the first", () => {
  const base = { name: "Test", marketType: "spot" };
  expect(createPaperAccountSchema.parse(base).symbol).toBe("SOLUSDT");
  expect(createPaperAccountSchema.parse({ ...base, symbol: "btcusdt" }).symbol).toBe("BTCUSDT");
  expect(createPaperAccountSchema.safeParse({ ...base, symbol: "DOGEUSDT" }).success).toBe(false);
});
