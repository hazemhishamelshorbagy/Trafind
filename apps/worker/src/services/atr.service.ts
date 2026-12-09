/**
 * What: Fetches recent candles and calculates the latest ATR value.
 * Why: Exposes volatility measurements to worker and API callers.
 */
import { findLatestCandles } from "@trafind/database";
import { calculateCandleATR, toStoredInterval } from "@trafind/trading-core";
import type { CandleIntervalName } from "@trafind/trading-core";

export async function getATR(
  symbol: string,
  interval: CandleIntervalName,
  period: number
) {
  if (!Number.isInteger(period) || period <= 0) {
    throw new Error("Invalid ATR period");
  }

  const candles = await findLatestCandles(
    symbol,
    toStoredInterval(interval),
    period + 1
  );

  if (candles.length < period + 1) {
    throw new Error("Not enough candles");
  }

  const input = candles.map((candle) => ({
    high: candle.high.toNumber(),
    low: candle.low.toNumber(),
    close: candle.close.toNumber()
  }));

  const values = calculateCandleATR(input, period);

 const atr = values[values.length - 1];
const latestClose = input[input.length - 1].close;

const atrPercent = (atr / latestClose) * 100;

return {
  symbol,
  interval,
  period,
  atr,
  atrPercent
};
}