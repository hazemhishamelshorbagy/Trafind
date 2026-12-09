/**
 * What: Tests the collected timeframes and their repair ranges.
 * Why: A range that is too short silently skips the slow timeframes.
 */
import { describe, expect, test } from "vitest";
import {
  emaTrendPullbackStrategy,
  getStrategyHistoryLength,
  intervalDurationMs,
} from "@trafind/trading-core";
import { detectMissingCandlesInRange } from "../../services/data-quality.service.js";
import { CANDLE_COLLECTIONS, getRecentRepairStartTime } from "../candle-collection.js";

describe("candle collection", () => {
  test.each(CANDLE_COLLECTIONS.map(({ interval }) => interval))(
    "the recent repair range always covers the newest closed %s candle",
    (interval) => {
      const duration = intervalDurationMs(interval);
      for (const now of ["2026-12-09T00:00:01Z", "2026-12-09T11:59:00Z", "2026-12-09T23:59:59Z"]) {
        const end = new Date(now);
        const missing = detectMissingCandlesInRange(
          [],
          getRecentRepairStartTime(interval, end),
          end,
          duration,
        );
        const newestClosed = Math.floor(end.getTime() / duration) * duration - duration;
        expect(missing.at(-1)?.getTime()).toBe(newestClosed);
      }
    },
  );

  test("hourly history covers the strategy lookback with room to catch up", () => {
    const hourly = CANDLE_COLLECTIONS.find(({ interval }) => interval === "1h");
    expect(hourly?.requiredForPaper).toBe(true);
    expect(hourly!.historyDays * 24).toBeGreaterThan(
      2 * getStrategyHistoryLength(emaTrendPullbackStrategy),
    );
  });
});

test("every trading timeframe has two years of backtest history plus warm-up", () => {
  const warmup = getStrategyHistoryLength(emaTrendPullbackStrategy);
  for (const interval of ["15m", "1h"] as const) {
    const collection = CANDLE_COLLECTIONS.find(
      (entry) => entry.interval === interval && !entry.requiredForPaper,
    );
    const days = collection!.historyDays - (warmup * intervalDurationMs(interval)) / 86_400_000;
    expect(days).toBeGreaterThan(2 * 365);
  }
});
