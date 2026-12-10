/**
 * What: Labels a market as rising, falling, or ranging.
 * Why: Four strategies of study 6 depend on the same label, so it has one definition.
 */
import type { Candle } from "../backtesting/backtest.types.js";
import { calculateADX } from "../indicators/adx.js";
import { calculateEMA } from "../indicators/moving-averages.js";

export type MarketRegime = "TRENDING_UP" | "TRENDING_DOWN" | "RANGING";

export const REGIME_ADX_PERIOD = 14;
export const REGIME_ADX_THRESHOLD = 25;
const SLOPE_EMA_PERIOD = 50;
/** The EMA is compared with its value this many candles earlier. */
const SLOPE_CANDLES = 5;
const MAX_HISTORY = 250;
const MIN_HISTORY = 100;

export interface HigherTrend {
  /** Relative change of EMA 50 over the last five candles. */
  slope: number;
  adx: number;
}

/** The latest values whose candle had closed at `closeTime`, or null without enough history. */
export type HigherTrendLookup = (closeTime: Date) => HigherTrend | null;

export function classifyRegime(adx: number, slope: number, threshold = REGIME_ADX_THRESHOLD): MarketRegime {
  if (adx < threshold || slope === 0) {
    return "RANGING";
  }
  return slope > 0 ? "TRENDING_UP" : "TRENDING_DOWN";
}

/**
 * Reads the trend of longer candles. Every value uses at most 250 candles up to its own
 * close, so it does not depend on how much history the caller has beyond that.
 */
export function createHigherTrendLookup(candles: Candle[]): HigherTrendLookup {
  const closeTimes = candles.map(({ closeTime }) => closeTime.getTime());
  const values = candles.map((_, index): HigherTrend | null => {
    const history = candles.slice(Math.max(0, index + 1 - MAX_HISTORY), index + 1);
    if (history.length < MIN_HISTORY) {
      return null;
    }
    const ema = calculateEMA(history.map(({ close }) => close), SLOPE_EMA_PERIOD);
    return {
      slope: ema[ema.length - 1] / ema[ema.length - 1 - SLOPE_CANDLES] - 1,
      adx: calculateADX(history, REGIME_ADX_PERIOD).at(-1)!,
    };
  });

  return (closeTime) => {
    const time = closeTime.getTime();
    let low = 0;
    let high = closeTimes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (closeTimes[middle] <= time) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low === 0 ? null : values[low - 1];
  };
}
