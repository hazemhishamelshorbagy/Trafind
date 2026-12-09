/**
 * What: Downloads and checks the candle history that only backtests use.
 * Why: It is large and paper trading does not need it, so it runs apart from
 * the startup check and the paper cycle. A failed download is retried on the next call; a finished
 * one is checked again daily, even if Binance itself has gaps.
 */
import {
  CANDLE_COLLECTIONS,
  getHistoryStartTime,
  type CandleCollection,
} from "../config/candle-collection.js";
import type { BinanceInterval, BinanceMarketType } from "../types/market.types.js";
import { repairMissingCandles } from "./data-repair.service.js";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface BacktestHistoryResult {
  interval: BinanceInterval;
  marketType: BinanceMarketType;
  repaired: number;
  /** Null when the download failed and the number is unknown. */
  missingCandles: number | null;
  error?: unknown;
}

export interface BacktestHistoryDependencies {
  collections: readonly CandleCollection[];
  repair: typeof repairMissingCandles;
  now: () => Date;
}

export function createBacktestHistorySync(
  overrides: Partial<BacktestHistoryDependencies> = {},
) {
  const deps: BacktestHistoryDependencies = {
    collections: CANDLE_COLLECTIONS.filter(({ requiredForPaper }) => !requiredForPaper),
    repair: repairMissingCandles,
    now: () => new Date(),
    ...overrides,
  };
  const lastCheckedAt = new Map<string, number>();

  /** Yields one result per market and timeframe that was due. */
  return async function* syncBacktestHistory(
    symbol: string,
  ): AsyncGenerator<BacktestHistoryResult> {
    for (const collection of deps.collections) {
      for (const marketType of collection.marketTypes) {
        const { interval } = collection;
        const key = `${symbol}:${marketType}:${interval}`;
        const now = deps.now();
        const last = lastCheckedAt.get(key);

        if (last !== undefined && now.getTime() - last < ONE_DAY_MS) {
          continue;
        }

        try {
          const { repaired, remaining } = await deps.repair({
            symbol,
            interval,
            marketType,
            startTime: getHistoryStartTime(collection, now),
            endTime: now,
          });
          lastCheckedAt.set(key, now.getTime());
          yield { interval, marketType, repaired, missingCandles: remaining };
        } catch (error) {
          yield { interval, marketType, repaired: 0, missingCandles: null, error };
        }
      }
    }
  };
}
