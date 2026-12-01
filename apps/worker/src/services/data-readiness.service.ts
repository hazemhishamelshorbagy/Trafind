import { findLatestCandles } from "@trafind/database";
import type { BinanceMarketType } from "../types/market.types.js";

const HOUR_MS = 60 * 60 * 1000;

let initialHistoryComplete = false;

export function setInitialHistoryComplete(complete: boolean): void {
  initialHistoryComplete = complete;
}

export function isInitialHistoryComplete(): boolean {
  return initialHistoryComplete;
}

export type CandleReadiness =
  | { ready: true }
  | {
      ready: false;
      reason:
        | "initial-history-incomplete"
        | "insufficient-history"
        | "stale-candles"
        | "missing-candles";
    };

export function assessHourlyCandleReadiness(
  openTimes: Date[],
  requiredCandles: number,
  now: Date = new Date(),
): CandleReadiness {
  if (!Number.isInteger(requiredCandles) || requiredCandles <= 0) {
    throw new Error("Required candle count must be a positive integer");
  }

  if (openTimes.length < requiredCandles) {
    return { ready: false, reason: "insufficient-history" };
  }

  const candles = openTimes.slice(-requiredCandles);
  const currentHourOpen =
    Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const latestExpectedOpen = currentHourOpen - HOUR_MS;
  const latestOpen = candles[candles.length - 1].getTime();

  if (latestOpen < latestExpectedOpen || latestOpen >= currentHourOpen) {
    return { ready: false, reason: "stale-candles" };
  }

  for (let index = 1; index < candles.length; index++) {
    if (candles[index].getTime() - candles[index - 1].getTime() !== HOUR_MS) {
      return { ready: false, reason: "missing-candles" };
    }
  }

  return { ready: true };
}

export function getHourlyReadinessWindow(
  now: Date,
  requiredCandles: number,
): { startTime: Date; endTime: Date } {
  if (
    !Number.isFinite(now.getTime()) ||
    !Number.isInteger(requiredCandles) ||
    requiredCandles <= 0
  ) {
    throw new Error("Invalid hourly readiness window");
  }

  const currentHourOpen = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;

  return {
    startTime: new Date(currentHourOpen - requiredCandles * HOUR_MS),
    endTime: now,
  };
}

export async function recoverReadinessAfterRepair(
  readiness: CandleReadiness,
  repair: () => Promise<{ remaining: number }>,
  recheck: () => Promise<CandleReadiness>,
): Promise<CandleReadiness> {
  if (readiness.ready || readiness.reason === "initial-history-incomplete") {
    return readiness;
  }

  const repairResult = await repair();
  if (repairResult.remaining > 0) {
    return { ready: false, reason: "missing-candles" };
  }

  return recheck();
}

export async function checkPaperTradingDataReadiness(
  symbol: string,
  marketType: BinanceMarketType,
  requiredCandles: number,
  now: Date = new Date(),
): Promise<CandleReadiness> {
  if (!isInitialHistoryComplete()) {
    return { ready: false, reason: "initial-history-incomplete" };
  }

  const candles = await findLatestCandles(
    symbol,
    "H1",
    requiredCandles,
    marketType,
  );

  return assessHourlyCandleReadiness(
    candles.map((candle) => candle.openTime),
    requiredCandles,
    now,
  );
}
