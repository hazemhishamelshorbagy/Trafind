import { beforeEach, expect, test, vi } from "vitest";

const { findCandlesByTimeRange } = vi.hoisted(() => ({ findCandlesByTimeRange: vi.fn() }));
vi.mock("@trafind/database", () => ({ findCandlesByTimeRange }));

import { getCheckTimes, loadAccountCheck } from "../services/account-check.js";

const HOUR = 3_600_000;
const account = {
  symbol: "SOLUSDT",
  marketType: "USD_M_FUTURES",
  interval: "H4",
  strategyName: "EMA cross 20/100",
  lastProcessedOpenTime: new Date("2026-12-10T13:00:00Z"),
  pendingAction: null
} as const;

let missing = 0;
beforeEach(() => {
  missing = 0;
  findCandlesByTimeRange.mockReset();
  findCandlesByTimeRange.mockImplementation(async (_symbol, _interval, start: Date, end: Date) =>
    Array.from({ length: (end.getTime() - start.getTime()) / HOUR }, (_, index) => ({
      openTime: new Date(start.getTime() + index * HOUR),
      closeTime: new Date(start.getTime() + (index + 1) * HOUR - 1),
      open: "100",
      high: "100",
      low: "100",
      // Falls at the end, so the fast average is the lower one.
      close: index >= 1900 ? "90" : "100",
      volume: "1"
    })).slice(missing)
  );
});

test.each([
  ["2026-12-10T11:00:00Z", "4h", "2026-12-10T12:00:00.000Z", "2026-12-10T16:00:00.000Z"],
  ["2026-12-10T14:00:00Z", "4h", "2026-12-10T12:00:00.000Z", "2026-12-10T16:00:00.000Z"],
  ["2026-12-10T10:00:00Z", "4h", "2026-12-10T08:00:00.000Z", "2026-12-10T12:00:00.000Z"],
  ["2026-12-10T11:00:00Z", "1h", "2026-12-10T12:00:00.000Z", "2026-12-10T13:00:00.000Z"]
] as const)("after the hour from %s, a %s account has seen the close at %s", (last, interval, closedAt, nextAt) => {
  const times = getCheckTimes(new Date(last), interval);
  expect([times.closedAt.toISOString(), times.nextAt.toISOString()]).toEqual([closedAt, nextAt]);
});

test("reads only candles until the last 4h close, with the strategy's full history", async () => {
  const check = await loadAccountCheck(account);
  const [, , start, end] = findCandlesByTimeRange.mock.calls[0];
  expect(end).toEqual(new Date("2026-12-10T12:00:00Z"));
  expect((end - start) / HOUR).toBe(2000);
  expect(check?.averages?.fast).toBeLessThan(check!.averages!.slow);
  expect(check?.waitingOrder).toBeNull();
});

test("shows no averages when an hour is missing or the strategy has none", async () => {
  missing = 1;
  expect((await loadAccountCheck(account))?.averages).toBeNull();
  findCandlesByTimeRange.mockClear();
  expect(await loadAccountCheck({ ...account, strategyName: "EMA Trend Pullback", pendingAction: "BUY" })).toMatchObject({
    averages: null,
    waitingOrder: "buy"
  });
  expect(findCandlesByTimeRange).not.toHaveBeenCalled();
  expect(await loadAccountCheck({ ...account, lastProcessedOpenTime: null })).toBeNull();
});
