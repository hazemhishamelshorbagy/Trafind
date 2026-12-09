/**
 * What: Tests when backtest-only history is downloaded again.
 * Why: One network failure must not leave a hole until the next day.
 */
import { expect, test, vi } from "vitest";
import { createBacktestHistorySync } from "../backtest-history.service.js";

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of source) {
    items.push(item);
  }
  return items;
}

test("retries failures on the next call and rechecks the rest daily", async () => {
  let now = Date.UTC(2026, 11, 9);
  const repair = vi
    .fn()
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValue({ repaired: 5, remaining: 2 });
  const sync = createBacktestHistorySync({
    collections: [
      {
        interval: "1d",
        marketTypes: ["SPOT", "USD_M_FUTURES"],
        historyDays: 10,
        requiredForPaper: false,
      },
    ],
    repair,
    now: () => new Date(now),
  });

  const first = await collect(sync("SOLUSDT"));
  expect(first.map(({ missingCandles }) => missingCandles)).toEqual([null, 2]);

  const second = await collect(sync("SOLUSDT"));
  expect(second.map(({ marketType }) => marketType)).toEqual(["SPOT"]);

  expect(await collect(sync("SOLUSDT"))).toEqual([]);

  now += 24 * 60 * 60 * 1000;
  expect(await collect(sync("SOLUSDT"))).toHaveLength(2);
});
