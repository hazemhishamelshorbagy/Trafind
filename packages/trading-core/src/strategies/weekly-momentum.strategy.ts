/**
 * What: Each week, ranks coins by their return of the last weeks and holds the strongest.
 * Why: Study 7 of docs/strategy-research.md. Every coin has its own Spot account, so the
 * shared engine does the fills. It is not registered for accounts, which see only one coin.
 */
import type { Candle, Strategy, TradingSignal } from "../backtesting/backtest.types.js";

const WEEK_MS = 7 * 86_400_000;
const VOLATILITY_DAYS = 30;
const DAYS_PER_YEAR = 365;
/** A coin that stays held is resized only when this far from its share. */
const RESIZE_TOLERANCE = 0.25;

export interface WeeklyMomentumSettings {
  /** Days of return that give the score. */
  lookback: number;
  /** How many coins are held. */
  hold: number;
  /** Annual volatility a held coin is scaled down to, or null for equal shares. */
  volatilityTarget: number | null;
}
export const WEEKLY_MOMENTUM: WeeklyMomentumSettings = { lookback: 21, hold: 4, volatilityTarget: null };

/** For each Sunday's close time, the share of the money each held coin should have. */
export type WeeklyShares = ReadonlyMap<number, ReadonlyMap<string, number>>;

const isSunday = (candle: Candle) => candle.openTime.getUTCDay() === 0;

function getVolatility(closes: number[]): number {
  const returns = closes.slice(1).map((close, index) => Math.log(close / closes[index]));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance * DAYS_PER_YEAR);
}

/**
 * Uses daily candles. A coin is ranked on a Sunday only if it has a candle that day and
 * enough history before it, so a coin that stopped trading drops out.
 */
export function rankWeekly(
  coins: ReadonlyMap<string, Candle[]>,
  { lookback, hold, volatilityTarget }: WeeklyMomentumSettings = WEEKLY_MOMENTUM,
): WeeklyShares {
  const history = Math.max(lookback, VOLATILITY_DAYS);
  const scores = new Map<number, Array<{ coin: string; score: number; share: number }>>();
  for (const [coin, candles] of coins) {
    for (let index = history; index < candles.length; index++) {
      if (!isSunday(candles[index])) {
        continue;
      }
      const closes = candles.slice(index - history, index + 1).map(({ close }) => close);
      const scale =
        volatilityTarget === null ? 1 : Math.min(1, volatilityTarget / getVolatility(closes.slice(-VOLATILITY_DAYS - 1)));
      const time = candles[index].closeTime.getTime();
      const entries = scores.get(time) ?? [];
      entries.push({
        coin,
        score: candles[index].close / candles[index - lookback].close - 1,
        share: scale / hold,
      });
      scores.set(time, entries);
    }
  }
  return new Map(
    [...scores].map(([time, entries]) => [
      time,
      new Map(
        entries
          .filter(({ score }) => score > 0)
          .sort((left, right) => right.score - left.score || left.coin.localeCompare(right.coin))
          .slice(0, hold)
          .map(({ coin, share }) => [coin, share]),
      ),
    ]),
  );
}

/** Asks for the coin's share at each Sunday's close and does nothing on other days. */
export function createWeeklyMomentumStrategy(coin: string, shares: WeeklyShares): Strategy {
  return {
    name: "Weekly momentum",
    minimumCandles: 1,
    lookbackCandles: 1,
    analyze(candles: Candle[]): TradingSignal {
      const candle = candles[candles.length - 1];
      if (!isSunday(candle)) {
        return { action: "HOLD", reason: "Decides on Sundays" };
      }
      const time = candle.closeTime.getTime();
      const exposure = shares.get(time)?.get(coin) ?? 0;
      const before = shares.get(time - WEEK_MS)?.get(coin) ?? 0;
      return {
        action: "HOLD",
        reason: exposure > 0 ? "Among the strongest coins" : "Not among the strongest coins",
        target: { exposure, tolerance: exposure > 0 && before > 0 ? RESIZE_TOLERANCE : 0 },
      };
    },
  };
}
