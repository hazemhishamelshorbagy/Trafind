/**
 * What: Lists which candles the worker keeps, for which markets, and how far back.
 * Why: Startup download, repair, and live feeds must all cover the same set.
 */
import { intervalDurationMs } from "@trafind/trading-core";
import type { BinanceInterval, BinanceMarketType } from "../types/market.types.js";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const MIN_REPAIR_CANDLES = 3;

export interface CandleCollection {
  interval: BinanceInterval;
  marketTypes: readonly BinanceMarketType[];
  historyDays: number;
  /** Paper trading waits until this history has no gaps, and a live feed follows it. */
  requiredForPaper: boolean;
}

const BOTH_MARKETS = ["SPOT", "USD_M_FUTURES"] as const;

/**
 * Hourly history must cover the longest strategy lookback (500 candles of 4h, built
 * from 2,000 hourly ones, 84 days) plus the time a paper account may need to catch
 * up after the worker was off.
 * The longer hourly history is separate, so paper trading never waits for it.
 * 800 days match the stored funding rates: two years plus indicator warm-up.
 */
export const CANDLE_COLLECTIONS: readonly CandleCollection[] = [
  { interval: "1m", marketTypes: ["SPOT"], historyDays: 30, requiredForPaper: true },
  { interval: "1h", marketTypes: BOTH_MARKETS, historyDays: 130, requiredForPaper: true },
  { interval: "1h", marketTypes: BOTH_MARKETS, historyDays: 800, requiredForPaper: false },
  { interval: "15m", marketTypes: BOTH_MARKETS, historyDays: 800, requiredForPaper: false },
  { interval: "4h", marketTypes: BOTH_MARKETS, historyDays: 800, requiredForPaper: false },
  { interval: "1d", marketTypes: BOTH_MARKETS, historyDays: 1500, requiredForPaper: false },
];

export function getHistoryStartTime(collection: CandleCollection, now: Date): Date {
  return new Date(now.getTime() - collection.historyDays * ONE_DAY_MS);
}

/**
 * Start of the range checked every cycle. One day is too short for daily
 * candles: no complete candle would both open and close inside it.
 */
export function getRecentRepairStartTime(interval: BinanceInterval, now: Date): Date {
  return new Date(
    now.getTime() - Math.max(ONE_DAY_MS, MIN_REPAIR_CANDLES * intervalDurationMs(interval)),
  );
}
