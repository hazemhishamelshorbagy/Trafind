/**
 * What: Recovers candles after the latest candle stored in PostgreSQL.
 * Why: Repairs gaps caused by worker downtime or a dropped live-WebSocket connection.
 */
import { findLatest } from "@trafind/database";
import { intervalDurationMs, toStoredInterval } from "@trafind/trading-core";
import { collectAndSaveHistoricalData } from "./historical-data.service.js";
import { BinanceInterval, BinanceMarketType } from "../types/market.types.js";


interface RecoveryParams {
  symbol: string;
  interval: BinanceInterval;
  marketType?: BinanceMarketType;
}

type LatestCandle = Pick<
  NonNullable<Awaited<ReturnType<typeof findLatest>>>,
  "openTime"
>;

export interface DataRecoveryDependencies {
  findLatest: (
    ...args: Parameters<typeof findLatest>
  ) => Promise<LatestCandle | null>;
  collectAndSaveHistoricalData: (
    ...args: Parameters<typeof collectAndSaveHistoricalData>
  ) => ReturnType<typeof collectAndSaveHistoricalData>;
  now: () => number;
}

const defaultDependencies: DataRecoveryDependencies = {
  findLatest,
  collectAndSaveHistoricalData,
  now: () => Date.now()
};

export async function recoverMissingCandles(
  {
    symbol,
    interval,
    marketType = "SPOT"
  }: RecoveryParams,
  dependencies: DataRecoveryDependencies = defaultDependencies
) {
  console.log("Starting data recovery...");

  const latestCandle = await dependencies.findLatest(
    symbol,
    toStoredInterval(interval),
    marketType
  );

  if (!latestCandle) {
    console.warn("No historical data found. Recovery skipped.");
    return;
  }

  const startTime =
    latestCandle.openTime.getTime() +
    intervalDurationMs(interval);

  const endTime = dependencies.now();

  if (startTime > endTime) {
    console.log("No missing candles found.");
    return;
  }

  console.log("Recovering candles:", {
    symbol,
    interval,
    marketType,
    from: new Date(startTime).toISOString(),
    to: new Date(endTime).toISOString()
  });

  const result = await dependencies.collectAndSaveHistoricalData({
    symbol,
    interval,
    marketType,
    startTime,
    endTime
  });

  console.log("Data recovery completed:", result);
}