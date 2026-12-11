/**
 * What: Each Sunday, ranks Futures coins by their return of the last weeks, then holds the
 * strongest long and the weakest short for the next week. Study 10 adds the reversal (buy the
 * weakest, sell the strongest) and a ranking at every daily close.
 * Why: Study 8. A rise or fall of the whole market moves both sides, so what is left is the
 * gap between strong and weak coins. Each coin has its own account and trades on hourly
 * candles, so the shared engine does every fill and funding payment. It is not
 * registered for accounts, which see only their own coin.
 */
import type { Candle, PositionSide, Strategy, TradingSignal } from "../backtesting/backtest.types.js";
import { HOLD } from "./entry-signals.js";

const DAY_MS = 86_400_000;

export interface WeeklyLongShortSettings {
  /** Days of return that rank the coins. */
  lookback: number;
  /** Coins on each side. */
  hold: number;
  /** Buy only rising coins and sell only falling ones. */
  onlyWithTrend: boolean;
  /** Study 10: buy the lowest scores and sell the highest. */
  reversal?: boolean;
  /** Study 10: rank at every daily close instead of each Sunday's. */
  daily?: boolean;
}

/** Days the sides of one ranking last: a week, or a day when ranked daily. */
export const getHoldDays = (settings: WeeklyLongShortSettings) => (settings.daily ? 1 : 7);

export const WEEKLY_LONG_SHORT: WeeklyLongShortSettings = { lookback: 21, hold: 4, onlyWithTrend: false };

/** A distant emergency exit, because the engine opens nothing without a stop. */
export const EMERGENCY_STOP_SHARE = 0.5;

/** For each ranking close (UTC), the side of every chosen coin until the next ranking. */
export type WeeklySides = ReadonlyMap<number, ReadonlyMap<string, Exclude<PositionSide, "FLAT">>>;

/**
 * `coins` holds daily candles. A coin is ranked at a close (each Sunday's, or every one with
 * `daily`) only if it has that close's candle and the one `lookback` days before. Ties go
 * alphabetically.
 */
export function rankWeeklyLongShort(
  coins: ReadonlyMap<string, readonly Candle[]>,
  settings: WeeklyLongShortSettings = WEEKLY_LONG_SHORT,
): WeeklySides {
  if (settings.reversal && settings.onlyWithTrend) {
    throw new Error("The trend filter applies to momentum only");
  }
  const closes = new Map<string, Map<number, number>>();
  const rankings = new Set<number>();
  for (const [coin, candles] of coins) {
    closes.set(coin, new Map(candles.map(({ closeTime, close }) => [closeTime.getTime(), close])));
    for (const { closeTime } of candles) {
      if (settings.daily || closeTime.getUTCDay() === 0) {
        rankings.add(closeTime.getTime());
      }
    }
  }
  const [top, bottom] = settings.reversal ? (["SHORT", "LONG"] as const) : (["LONG", "SHORT"] as const);

  const result = new Map<number, Map<string, Exclude<PositionSide, "FLAT">>>();
  for (const time of [...rankings].sort((left, right) => left - right)) {
    const scores: Array<{ coin: string; value: number }> = [];
    for (const [coin, byTime] of closes) {
      const now = byTime.get(time);
      const before = byTime.get(time - settings.lookback * DAY_MS);
      if (now !== undefined && before !== undefined && before > 0) {
        scores.push({ coin, value: now / before - 1 });
      }
    }
    if (scores.length < 2 * settings.hold) {
      continue;
    }
    scores.sort((left, right) => right.value - left.value || left.coin.localeCompare(right.coin));
    const sides = new Map<string, Exclude<PositionSide, "FLAT">>();
    for (const { coin, value } of scores.slice(0, settings.hold)) {
      if (!settings.onlyWithTrend || value > 0) {
        sides.set(coin, top);
      }
    }
    for (const { coin, value } of scores.slice(-settings.hold)) {
      if (!settings.onlyWithTrend || value < 0) {
        sides.set(coin, bottom);
      }
    }
    result.set(time, sides);
  }
  return result;
}

export interface WeeklyLongShortOptions {
  /**
   * Forward test 1: a coin whose emergency stop was hit stays out until the next ranking.
   * Study 8 ran without it.
   */
  outAfterStop?: boolean;
  /** Days the sides of a ranking last (`getHoldDays`); 7 when not given. */
  holdDays?: number;
  /** Study 10: the long side holds the weakest coins, for the reasons in the trade list. */
  reversal?: boolean;
}

const HOUR_MS = 3_600_000;
/** Hours after a ranking in which a coin may enter, with forward test 1's rule. */
const ENTRY_HOURS = 2;

/**
 * Runs on hourly candles. Between rankings it keeps the side of the last one; `holdDays`
 * without a ranking, or a coin left out, means no position. A change of side takes two
 * hours, because one signal never closes and reverses.
 */
export function createWeeklyLongShortStrategy(
  coin: string,
  sides: WeeklySides,
  { outAfterStop = false, holdDays = 7, reversal = false }: WeeklyLongShortOptions = {},
): Strategy {
  const times = [...sides.keys()].sort((left, right) => left - right);
  const wantedAt = (time: number): PositionSide => {
    let low = 0;
    let high = times.length - 1;
    let found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (times[middle] <= time) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    if (found < 0 || time - times[found] >= holdDays * DAY_MS) {
      return "FLAT";
    }
    return sides.get(times[found])!.get(coin) ?? "FLAT";
  };
  const rankedAt = (time: number) => times.filter((ranked) => ranked <= time).at(-1);

  return {
    name: "Weekly long-short",
    minimumCandles: 1,
    lookbackCandles: 1,
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      const { close, closeTime } = candles[candles.length - 1];
      const wanted = wantedAt(closeTime.getTime());
      if (wanted === position) {
        return HOLD;
      }
      if (position !== "FLAT") {
        return { action: position === "LONG" ? "SELL" : "BUY", reason: "Left its group" };
      }
      // Entries come only in the first two hours after a ranking (the second after a change of
      // side). Flat later in the week while still in its group means a stop: it stays out.
      if (outAfterStop && closeTime.getTime() - (rankedAt(closeTime.getTime()) ?? 0) > ENTRY_HOURS * HOUR_MS) {
        return { action: "HOLD", reason: "Stopped this week" };
      }
      return wanted === "LONG"
        ? { action: "BUY", reason: reversal ? "Among the weakest" : "Among the strongest", stopLoss: close * (1 - EMERGENCY_STOP_SHARE) }
        : { action: "SELL", reason: reversal ? "Among the strongest" : "Among the weakest", stopLoss: close * (1 + EMERGENCY_STOP_SHARE) };
    },
  };
}
