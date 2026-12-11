/**
 * What: Collects, validates, maps, and saves historical Binance candles.
 * Why: Bridges external kline data to the PostgreSQL candle repository with resumable batches.
 */
import { collectHistoricalKlines } from "../collectors/historical-data.collector.js";
import { log } from "../observability/index.js";

import { mapBinanceKline } from "../mappers/binance.mapper.js";
import { BinanceInterval } from "../types/market.types.js";

import {
  validateCandle,
  isCandleClosed,
} from "../validators/candle.validator.js";

import { saveMany, findLatest } from "@trafind/database";
import { intervalDurationMs, toStoredInterval } from "@trafind/trading-core";

interface HistoricalDataParams {
  symbol: string;
  interval: BinanceInterval;
  marketType?: "SPOT" | "USD_M_FUTURES";
  startTime: number;
  endTime: number;
  resumeFromLatest?: boolean;
}

export async function collectAndSaveHistoricalData({
  symbol,
  interval,
  marketType = "SPOT",
  startTime,
  endTime,
  resumeFromLatest = true,
}: HistoricalDataParams) {
  let totalReceived = 0;
  let totalValid = 0;
  let totalSaved = 0;
  let totalSkipped = 0;
  const dbInterval = toStoredInterval(interval);
const latestCandle = resumeFromLatest
  ? await findLatest(symbol, dbInterval, marketType)
  : null;

const nextStartTime = latestCandle
  ? latestCandle.openTime.getTime() + intervalDurationMs(interval)
  : startTime;

const effectiveStartTime = resumeFromLatest
  ? Math.max(startTime, nextStartTime)
  : startTime;
  for await (const batch of collectHistoricalKlines({
    symbol,
    interval,
    marketType,
    startTime: effectiveStartTime,
    endTime,
  })) {
    totalReceived += batch.length;

    const mappedCandles = batch.map((kline) =>
      mapBinanceKline(kline, symbol, interval),
    );

    const validCandles = mappedCandles.filter(
      (candle) => validateCandle(candle) && isCandleClosed(candle),
    );

    totalValid += validCandles.length;
    totalSkipped += batch.length - validCandles.length;

    const databaseCandles = validCandles.map((candle) => ({
      ...candle,
      interval: toStoredInterval(candle.interval),
      marketType,
    }));

    const saved = await saveMany(databaseCandles);

    totalSaved += saved;

    log.debug("Candles saved", {
      symbol,
      interval,
      marketType,
      received: batch.length,
      valid: validCandles.length,
      saved,
      skipped: batch.length - validCandles.length,
    });
  }

  return {
    totalReceived,
    totalValid,
    totalSaved,
    totalSkipped,
  };
}
