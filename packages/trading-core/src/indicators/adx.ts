/**
 * What: Calculates Wilder's Average Directional Index.
 * Why: Shows how strongly a market moves in one direction, whichever it is.
 */
import { calculateATR, calculateTrueRanges } from "./atr.js";

interface CandleInput {
  high: number;
  low: number;
  close: number;
}

/** One value per candle from candle 2 × period on. The last belongs to the last candle. */
export function calculateADX(candles: CandleInput[], period: number): number[] {
  if (!Number.isInteger(period) || period <= 0 || candles.length < period * 2) {
    throw new Error("Invalid ADX input");
  }

  const rises: number[] = [];
  const falls: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const up = candles[i].high - candles[i - 1].high;
    const down = candles[i - 1].low - candles[i].low;
    rises.push(up > down && up > 0 ? up : 0);
    falls.push(down > up && down > 0 ? down : 0);
  }

  // All three are smoothed like ATR, so their ratios equal Wilder's running sums.
  const range = calculateATR(calculateTrueRanges(candles), period);
  const plus = calculateATR(rises, period);
  const minus = calculateATR(falls, period);
  const directional = range.map((value, index) => {
    const sum = plus[index] + minus[index];
    return value === 0 || sum === 0 ? 0 : (100 * Math.abs(plus[index] - minus[index])) / sum;
  });

  return calculateATR(directional, period);
}
