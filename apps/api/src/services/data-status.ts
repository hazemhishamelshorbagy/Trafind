/**
 * What: Turns stored candle counts into gaps and freshness per series.
 * Why: The office shows whether market data can be trusted, from one rule.
 */
import {
  fromStoredInterval,
  intervalDurationMs,
  type CandleIntervalName,
  type StoredCandleInterval
} from "@trafind/trading-core";

/** The worker adds candles every five minutes; allow two cycles. */
const FRESHNESS_GRACE_MS = 10 * 60_000;

export interface CandleSeriesSummary {
  symbol: string;
  marketType: "SPOT" | "USD_M_FUTURES";
  interval: StoredCandleInterval;
  candles: number;
  firstOpenTime: Date;
  lastOpenTime: Date;
}

export interface CandleSeriesStatus {
  symbol: string;
  marketType: "spot" | "usdm";
  interval: CandleIntervalName;
  candles: number;
  firstOpenTime: string;
  lastOpenTime: string;
  /** Candles absent between the first and last stored ones. */
  missingCandles: number;
  /** Whether the newest closed candle is stored. */
  upToDate: boolean;
}

export function describeCandleSeries(
  summary: CandleSeriesSummary,
  now: Date
): CandleSeriesStatus {
  const interval = fromStoredInterval(summary.interval);
  const duration = intervalDurationMs(interval);
  const first = summary.firstOpenTime.getTime();
  const last = summary.lastOpenTime.getTime();

  return {
    symbol: summary.symbol,
    marketType: summary.marketType === "SPOT" ? "spot" : "usdm",
    interval,
    candles: summary.candles,
    firstOpenTime: summary.firstOpenTime.toISOString(),
    lastOpenTime: summary.lastOpenTime.toISOString(),
    missingCandles: Math.max(0, (last - first) / duration + 1 - summary.candles),
    // The candle after the last stored one must not have closed long ago.
    upToDate: last + 2 * duration + FRESHNESS_GRACE_MS > now.getTime()
  };
}

const FUTURES_KINDS = {
  MARK_PRICE: "mark-price",
  PREMIUM_INDEX: "premium-index",
  OPEN_INTEREST: "open-interest"
} as const;

/** The other Futures series are hourly too, so the same rules apply. */
export function describeFuturesSeries(
  { symbol, kind, rows, first, last }: {
    symbol: string;
    kind: keyof typeof FUTURES_KINDS;
    rows: number;
    first: Date;
    last: Date;
  },
  now: Date
) {
  const { marketType: _marketType, interval: _interval, ...status } = describeCandleSeries(
    {
      symbol,
      marketType: "USD_M_FUTURES",
      interval: "H1",
      candles: rows,
      firstOpenTime: first,
      lastOpenTime: last
    },
    now
  );
  return { ...status, kind: FUTURES_KINDS[kind] };
}

/** Shares one result between callers for a while, and between concurrent calls. */
export function cacheFor<T>(
  ttlMs: number,
  load: () => Promise<T>,
  now: () => number = Date.now
): () => Promise<T> {
  let cached: { at: number; value: Promise<T> } | undefined;

  return () => {
    if (!cached || now() - cached.at >= ttlMs) {
      const entry = { at: now(), value: load() };
      cached = entry;
      entry.value.catch(() => {
        if (cached === entry) {
          cached = undefined;
        }
      });
    }
    return cached.value;
  };
}
