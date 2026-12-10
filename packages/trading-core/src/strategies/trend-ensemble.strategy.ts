/**
 * What: A long-only trend strategy that averages several breakout windows.
 * Why: Study 4 of docs/strategy-research.md tests it with a published paper's settings.
 * It is not registered for accounts.
 */
import type { Candle, Strategy, TradingSignal } from "../backtesting/backtest.types.js";
import { calculateHistoricalVolatility } from "../indicators/volatility.js";

export const TREND_ENSEMBLE_WINDOWS: readonly number[] = [5, 10, 20, 30, 60, 90, 150, 250, 360];

const TARGET_VOLATILITY = 0.25;
const VOLATILITY_DAYS = 90;
const DAYS_PER_YEAR = 365;
const RESIZE_TOLERANCE = 0.2;

/** The highest (or, with `sign` -1, lowest) of each day's last `window` closes. */
function rollingExtreme(closes: number[], window: number, sign: 1 | -1): number[] {
  // Days that can still become the extreme, best first.
  const days: number[] = [];
  let first = 0;
  return closes.map((close, day) => {
    while (days.length > first && sign * closes[days[days.length - 1]] <= sign * close) {
      days.pop();
    }
    days.push(day);
    if (days[first] <= day - window) {
      first++;
    }
    return closes[days[first]];
  });
}

/**
 * Whether one window is in the trend after each close. It enters at the highest close
 * of the window and leaves at or below a stop that follows the middle and never falls.
 */
export function findTrendDays(closes: number[], window: number): boolean[] {
  const highest = rollingExtreme(closes, window, 1);
  const lowest = rollingExtreme(closes, window, -1);
  let isIn = false;
  let stop = 0;
  return closes.map((close, day) => {
    if (day < window - 1) {
      return false;
    }
    const wasIn = isIn;
    if (close === highest[day]) {
      isIn = true;
    } else if (close <= stop) {
      isIn = false;
    }
    const middle = (highest[day] + lowest[day]) / 2;
    // This is the stop for the next day.
    stop = wasIn && isIn ? Math.max(stop, middle) : middle;
    return isIn;
  });
}

/** Needs daily candles from the coin's first day, because each stop depends on its past. */
export function createTrendEnsembleStrategy(windows: readonly number[] = TREND_ENSEMBLE_WINDOWS): Strategy {
  return {
    name: `Trend ensemble ${windows.join("/")}`,
    minimumCandles: VOLATILITY_DAYS + 1,
    analyze(candles: Candle[]): TradingSignal {
      if (candles.length <= VOLATILITY_DAYS) {
        return { action: "HOLD", reason: `Need at least ${VOLATILITY_DAYS + 1} candles` };
      }
      const closes = candles.map(({ close }) => close);
      const trends = windows.map((window) => findTrendDays(closes, window).slice(-2));
      const count = trends.filter(([, today]) => today).length;
      const hasChanged = trends.some(([yesterday, today]) => yesterday !== today);
      const volatility =
        (calculateHistoricalVolatility(closes.slice(-VOLATILITY_DAYS - 1)) / 100) * Math.sqrt(DAYS_PER_YEAR);
      return {
        action: "HOLD",
        reason: `${count} of ${windows.length} trend windows are in`,
        target: {
          exposure: (count / windows.length) * Math.min(1, TARGET_VOLATILITY / volatility),
          tolerance: hasChanged ? 0 : RESIZE_TOLERANCE,
        },
      };
    },
  };
}
