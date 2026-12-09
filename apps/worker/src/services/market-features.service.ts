/**
 * What: Fetches recent candles and calculates their market features.
 * Why: Provides the API-facing worker with normalized candle metrics.
 */
import { findLatestCandles } from "@trafind/database";
import { calculateMarketFeatures, CandleInput, toStoredInterval } from "@trafind/trading-core";
import type { CandleIntervalName } from "@trafind/trading-core";

export async function getLatestMarketFeatures(
  symbol: string,
  interval: CandleIntervalName,
  limit: number
) {
  const candles = await findLatestCandles(
    symbol,
    toStoredInterval(interval),
    limit
  );

  return candles.map((candle) => {
    const input: CandleInput = {
      open: candle.open.toNumber(),
      high: candle.high.toNumber(),
      low: candle.low.toNumber(),
      close: candle.close.toNumber(),
      volume: candle.volume.toNumber()
    };

    return {
      openTime: candle.openTime,
      ...calculateMarketFeatures(input)
    };
  });
}