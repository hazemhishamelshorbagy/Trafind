/**
 * What: Builds trend-following strategies that trade both directions.
 * Why: The study in docs/strategy-research.md compares them and their neighbouring
 * settings. Only the one that passed is registered for accounts.
 */
import type { Candle, PositionSide, Strategy, TradingSignal } from "../backtesting/backtest.types.js";
import { calculateEMA } from "../indicators/moving-averages.js";
import { selectStrategyHistory } from "../paper/paper-trading.engine.js";
import { ATR_LOOKBACK_CANDLES, ATR_PERIOD, HOLD, openLong, openShort } from "./entry-signals.js";

/** The highest high and lowest low of the `period` candles before the last one. */
function previousRange(candles: Candle[], period: number) {
  const range = candles.slice(-period - 1, -1);
  return {
    high: Math.max(...range.map(({ high }) => high)),
    low: Math.min(...range.map(({ low }) => low)),
  };
}

/** Follows a close outside the recent range, and leaves when a shorter range breaks the other way. */
export function createBreakoutStrategy(entryPeriod: number, exitPeriod: number): Strategy {
  const minimumCandles = Math.max(entryPeriod, exitPeriod, ATR_PERIOD) + 1;
  return {
    name: `Breakout ${entryPeriod}/${exitPeriod}`,
    minimumCandles,
    lookbackCandles: Math.max(minimumCandles, ATR_LOOKBACK_CANDLES),
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      if (candles.length < minimumCandles) {
        return { action: "HOLD", reason: `Need at least ${minimumCandles} candles` };
      }
      const { close } = candles[candles.length - 1];
      if (position !== "FLAT") {
        const { high, low } = previousRange(candles, exitPeriod);
        if (position === "LONG" && close < low) {
          return { action: "SELL", reason: `Closed below the ${exitPeriod}-candle low` };
        }
        if (position === "SHORT" && close > high) {
          return { action: "BUY", reason: `Closed above the ${exitPeriod}-candle high` };
        }
        return HOLD;
      }
      const { high, low } = previousRange(candles, entryPeriod);
      if (close > high) {
        return openLong(candles, 2, `Closed above the ${entryPeriod}-candle high`);
      }
      if (close < low) {
        return openShort(candles, 2, `Closed below the ${entryPeriod}-candle low`);
      }
      return HOLD;
    },
  };
}

/**
 * Follows the side of the slow average that the fast one is on. A cross still
 * counts one candle later, because the signal that closes a position cannot also
 * open the opposite one.
 */
export function createEmaCrossStrategy(fastPeriod: number, slowPeriod: number): Strategy {
  const minimumCandles = slowPeriod + 2;
  return {
    name: `EMA cross ${fastPeriod}/${slowPeriod}`,
    minimumCandles,
    // Like EMA Trend Pullback: five slow periods forget the starting value.
    lookbackCandles: slowPeriod * 5,
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      if (candles.length < minimumCandles) {
        return { action: "HOLD", reason: `Need at least ${minimumCandles} candles` };
      }
      const closes = candles.map(({ close }) => close);
      const fast = calculateEMA(closes, fastPeriod).slice(-3);
      const slow = calculateEMA(closes, slowPeriod).slice(-3);
      const [twoAgo, oneAgo, now] = fast.map((value, index) => value - slow[index]);

      if (position === "LONG") {
        return now < 0
          ? { action: "SELL", reason: `EMA ${fastPeriod} fell below EMA ${slowPeriod}` }
          : HOLD;
      }
      if (position === "SHORT") {
        return now > 0
          ? { action: "BUY", reason: `EMA ${fastPeriod} rose above EMA ${slowPeriod}` }
          : HOLD;
      }
      if (now > 0 && (oneAgo <= 0 || twoAgo <= 0)) {
        return openLong(candles, 3, `EMA ${fastPeriod} crossed above EMA ${slowPeriod}`);
      }
      if (now < 0 && (oneAgo >= 0 || twoAgo >= 0)) {
        return openShort(candles, 3, `EMA ${fastPeriod} crossed below EMA ${slowPeriod}`);
      }
      return HOLD;
    },
  };
}

/**
 * Passed study 1 on 4h Futures candles, but study 3 (2021 to 2024) was unclear. Its
 * settings stay fixed during paper trading.
 */
export const emaCrossStrategy = createEmaCrossStrategy(20, 100);

/** EMA 20 and EMA 100 as `emaCrossStrategy` sees them after the last candle, or null without enough candles. */
export function getEmaCrossAverages(candles: Candle[]): { fast: number; slow: number } | null {
  if (candles.length < emaCrossStrategy.minimumCandles) {
    return null;
  }
  const closes = selectStrategyHistory(emaCrossStrategy, candles).map(({ close }) => close);
  return { fast: calculateEMA(closes, 20).at(-1)!, slow: calculateEMA(closes, 100).at(-1)! };
}
