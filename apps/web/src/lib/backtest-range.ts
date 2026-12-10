/**
 * What: Turns "the last N days" into a range the backtest API accepts.
 * Why: The API needs whole candles and limits how many one test may replay.
 */
import type { CandleInterval } from "./types";

const DAY_MS = 86_400_000;

export const BACKTEST_INTERVALS = ["15m", "1h", "4h", "1d"] as const satisfies readonly CandleInterval[];
export type BacktestInterval = (typeof BACKTEST_INTERVALS)[number];

const CANDLES_PER_DAY: Record<BacktestInterval, number> = { "15m": 96, "1h": 24, "4h": 6, "1d": 1 };
/** The API's limits. */
const MIN_CANDLES = 201;
const MAX_CANDLES = 20_000;

const PERIODS = [
  { days: 30, label: "Last month" },
  { days: 90, label: "Last 3 months" },
  { days: 180, label: "Last 6 months" },
  { days: 365, label: "Last year" },
  { days: 730, label: "Last 2 years" },
  { days: 1095, label: "Last 3 years" },
];

/** Collected history is 800 days, or 1,500 for daily candles. */
export function availablePeriods(interval: BacktestInterval, marketType: "spot" | "usdm" = "spot") {
  const isFutures = marketType === "usdm";
  // Futures need hourly candles and funding too, which go back 800 days.
  const historyDays = interval === "1d" && !isFutures ? 1500 : 800;
  return PERIODS.filter(({ days }) => {
    const candles = days * CANDLES_PER_DAY[interval];
    const replayed = isFutures ? days * Math.max(24, CANDLES_PER_DAY[interval]) : candles;
    return days < historyDays && candles >= MIN_CANDLES && replayed <= MAX_CANDLES;
  });
}

/** Whole UTC days, ending at the last midnight, fit every interval. */
export function backtestRange(days: number, now: number) {
  const end = Math.floor(now / DAY_MS) * DAY_MS;
  return {
    startTime: new Date(end - days * DAY_MS).toISOString(),
    endTimeExclusive: new Date(end).toISOString(),
  };
}
