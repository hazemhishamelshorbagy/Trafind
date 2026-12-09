/**
 * What: Fetches recent candles and calculates historical volatility.
 * Why: Exposes volatility measurements to worker and API callers.
 */
import { findLatestCandles } from "@trafind/database";
import { calculateHistoricalVolatility, toStoredInterval } from "@trafind/trading-core";
import type { CandleIntervalName } from "@trafind/trading-core";

export async function getHistoricalVolatility(
  symbol: string,
  interval: CandleIntervalName,
  limit: number
) {
  const candles = await findLatestCandles(
    symbol,
    toStoredInterval(interval),
    limit
  );

  if (candles.length < 2) {
    throw new Error("Not enough candles to calculate volatility");
  }

  const closes = candles.map((candle) =>
    candle.close.toNumber()
  );

  return calculateHistoricalVolatility(closes);
}