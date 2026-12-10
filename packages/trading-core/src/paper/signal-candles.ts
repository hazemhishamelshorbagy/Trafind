/**
 * What: Builds a strategy's longer candles from the hourly ones an account trades
 * on, and picks what the strategy may see at each step.
 * Why: A 4h strategy decides when its 4h candle closes, while stops, risk limits,
 * and funding are checked every hour. Backtests and paper accounts share this.
 */
import type { Candle, Strategy } from "../backtesting/backtest.types.js";
import { intervalDurationMs, type CandleIntervalName } from "../config/candle-intervals.js";
import { getStrategyHistoryLength, selectStrategyHistory } from "./paper-trading.engine.js";

/** Candle lengths a paper account's strategy can decide on. */
export const PAPER_INTERVALS = ["1h", "4h"] as const satisfies readonly CandleIntervalName[];

const HOUR_MS = intervalDurationMs("1h");

/** Manages the open position between two closes of the strategy's own candles. */
const betweenSignals: Strategy = {
  name: "Between signals",
  minimumCandles: 0,
  analyze: () => ({ action: "HOLD", reason: "Waiting for the candle to close" }),
};

/**
 * Joins shorter candles into UTC-aligned candles of `interval`, as Binance does.
 * A candle with any part missing is left out, so an unfinished one is never used.
 */
export function aggregateCandles(candles: Candle[], interval: CandleIntervalName): Candle[] {
  const durationMs = intervalDurationMs(interval);
  const joined: Candle[] = [];
  let parts: Candle[] = [];

  for (const candle of candles) {
    const openTime = candle.openTime.getTime();
    const previous = parts.at(-1);
    if (openTime % durationMs === 0) {
      parts = [candle];
    } else if (previous && previous.closeTime.getTime() + 1 === openTime) {
      parts.push(candle);
    } else {
      parts = [];
      continue;
    }

    if (candle.closeTime.getTime() + 1 === parts[0].openTime.getTime() + durationMs) {
      joined.push({
        openTime: parts[0].openTime,
        closeTime: candle.closeTime,
        open: parts[0].open,
        high: Math.max(...parts.map(({ high }) => high)),
        low: Math.min(...parts.map(({ low }) => low)),
        close: candle.close,
        volume: parts.reduce((sum, { volume }) => sum + volume, 0),
      });
      parts = [];
    }
  }

  return joined;
}

/** Hourly candles that hold the full history of a strategy deciding on `interval`. */
export function getRequiredHourlyCandles(
  strategy: Pick<Strategy, "minimumCandles" | "lookbackCandles">,
  interval: CandleIntervalName,
): number {
  const hours = intervalDurationMs(interval) / HOUR_MS;
  if (!Number.isInteger(hours)) {
    throw new Error(`Paper accounts cannot decide on ${interval} candles`);
  }
  return getStrategyHistoryLength(strategy) * hours;
}

/**
 * The strategy and history for one engine step. `closingIndex` is the strategy's
 * candle that closes together with the traded one, or undefined if none does.
 */
export function selectStrategyStep(
  strategy: Strategy,
  signalCandles: Candle[],
  closingIndex: number | undefined,
): { strategy: Strategy; history: Candle[] } {
  return closingIndex === undefined
    ? { strategy: betweenSignals, history: [] }
    : { strategy, history: selectStrategyHistory(strategy, signalCandles, closingIndex) };
}
