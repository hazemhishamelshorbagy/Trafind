/**
 * What: Study 9's grid: each day close with no grid running, a grid of ±8% around the close,
 * long above the 50-day average and short below it, with a stop 2.8% beyond the losing edge.
 * Why: It turns the grids the user traded by eye into fixed rules that can be tested.
 */
import type { Strategy } from "../backtesting/backtest.types.js";

export interface GridSettings {
  /** Daily closes in the average that picks the side, including the last one. */
  averageDays: number;
  /** Share of the close from it to each edge of the range. */
  width: number;
  steps: number;
  /** Share of the losing edge from it to the stop. */
  stopBeyond: number;
}

export const STUDY_9_GRID: Readonly<GridSettings> = { averageDays: 50, width: 0.08, steps: 20, stopBeyond: 0.028 };

/** Decides on daily candles; the engine starts the grid at the next open only if none runs. */
export function createGridStrategy(settings: GridSettings = STUDY_9_GRID): Strategy {
  const { averageDays, width, steps, stopBeyond } = settings;
  return {
    name: `Grid ±${width * 100}% in ${steps} steps`,
    minimumCandles: averageDays,
    lookbackCandles: averageDays,
    analyze(candles) {
      if (candles.length < averageDays) {
        return { action: "HOLD", reason: "Not enough days for the average" };
      }
      const close = candles[candles.length - 1].close;
      const average = candles.slice(-averageDays).reduce((sum, { close: value }) => sum + value, 0) / averageDays;
      const side = close > average ? "LONG" : "SHORT";
      const lower = close * (1 - width);
      const upper = close * (1 + width);
      return {
        action: "HOLD",
        reason: `${side === "LONG" ? "Long" : "Short"} grid: close ${close} is ${side === "LONG" ? "above" : "not above"} the ${averageDays}-day average ${average.toFixed(4)}`,
        grid: {
          side,
          reference: close,
          lower,
          upper,
          steps,
          stopLoss: side === "LONG" ? lower * (1 - stopBeyond) : upper * (1 + stopBeyond),
        },
      };
    },
  };
}
