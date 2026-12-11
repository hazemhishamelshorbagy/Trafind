/**
 * What: Each Sunday's daily close (UTC), gives every coin the side of its own return over the
 * last `lookback` days: long if it rose, short if it fell. The sides last a week and are traded
 * by the weekly long-short strategy, one account per coin.
 * Why: Study 12. Measurement 2 found this the only behaviour that held in every year and coin
 * after costs, on five coins that are large today; study 12 tests it on point-in-time coins.
 */
import type { Candle } from "../backtesting/backtest.types.js";
import type { WeeklySides } from "./weekly-long-short.strategy.js";

const DAY_MS = 86_400_000;

/**
 * `coins` holds daily candles. A coin gets a side at a Sunday close only if it has that close's
 * candle and the one `lookback` days before; an unchanged price gives no side.
 */
export function rankTimeSeriesMomentum(coins: ReadonlyMap<string, readonly Candle[]>, lookback: number): WeeklySides {
  if (!Number.isInteger(lookback) || lookback < 1) {
    throw new Error("lookback must be a positive whole number of days");
  }
  const closes = new Map<string, Map<number, number>>();
  const sundays = new Set<number>();
  for (const [coin, candles] of coins) {
    closes.set(coin, new Map(candles.map(({ closeTime, close }) => [closeTime.getTime(), close])));
    for (const { closeTime } of candles) {
      if (closeTime.getUTCDay() === 0) sundays.add(closeTime.getTime());
    }
  }
  const result = new Map<number, Map<string, "LONG" | "SHORT">>();
  for (const time of [...sundays].sort((left, right) => left - right)) {
    const sides = new Map<string, "LONG" | "SHORT">();
    for (const [coin, byTime] of closes) {
      const now = byTime.get(time);
      const before = byTime.get(time - lookback * DAY_MS);
      if (now === undefined || before === undefined || !(before > 0) || now === before) continue;
      sides.set(coin, now > before ? "LONG" : "SHORT");
    }
    result.set(time, sides);
  }
  return result;
}
