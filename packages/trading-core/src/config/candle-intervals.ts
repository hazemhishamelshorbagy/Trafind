/**
 * What: The candle timeframes the system knows, with their stored names and lengths.
 * Why: Collection, storage, and backtests must agree on one list.
 */
export const CANDLE_INTERVALS = {
  "1m": { stored: "M1", durationMs: 60_000 },
  "5m": { stored: "M5", durationMs: 5 * 60_000 },
  "15m": { stored: "M15", durationMs: 15 * 60_000 },
  "1h": { stored: "H1", durationMs: 60 * 60_000 },
  "4h": { stored: "H4", durationMs: 4 * 60 * 60_000 },
  "1d": { stored: "D1", durationMs: 24 * 60 * 60_000 },
} as const;

/** Timeframe as Binance and the API write it. */
export type CandleIntervalName = keyof typeof CANDLE_INTERVALS;
/** Timeframe as the database enum writes it. */
export type StoredCandleInterval = (typeof CANDLE_INTERVALS)[CandleIntervalName]["stored"];

export const CANDLE_INTERVAL_NAMES = Object.keys(CANDLE_INTERVALS) as [
  CandleIntervalName,
  ...CandleIntervalName[],
];

export function toStoredInterval(interval: CandleIntervalName): StoredCandleInterval {
  return CANDLE_INTERVALS[interval].stored;
}

export function fromStoredInterval(stored: StoredCandleInterval): CandleIntervalName {
  const name = CANDLE_INTERVAL_NAMES.find((key) => CANDLE_INTERVALS[key].stored === stored);
  if (!name) {
    throw new Error(`Unknown candle interval: ${stored}`);
  }
  return name;
}

export function intervalDurationMs(interval: CandleIntervalName): number {
  return CANDLE_INTERVALS[interval].durationMs;
}
