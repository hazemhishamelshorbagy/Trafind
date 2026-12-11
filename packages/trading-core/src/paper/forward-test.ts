/**
 * What: The fixed rules of forward test 1 that the live portfolio and the archive replay share:
 * its dates, sizing and costs, when coins are chosen, the weekly ranking, and which new
 * contracts it may sell.
 * Why: The decision uses the replay and requires it to match the live account, so both must
 * read the rules from one place (docs/strategy-research.md, forward test 1).
 */
import { TAKER_FEE_RATES } from "../backtesting/backtest.config.js";
import type { Candle, PositionSide } from "../backtesting/backtest.types.js";
import { isCoinContract } from "../config/futures-universe.js";
import { rankWeeklyLongShort, type WeeklySides } from "../strategies/weekly-long-short.strategy.js";
import type { PaperRiskConfig } from "./paper-trading.engine.js";
import { aggregateCandles } from "./signal-candles.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

export const FORWARD_TEST = {
  /** No start before this Monday. */
  earliestStart: Date.UTC(2026, 11, 14),
  weeks: 26,
  /** Coins are chosen at the start and again after this many weeks. */
  universeWeeks: 13,
  capitalPerCoin: 1000,
  /** Positions of idea B opened in these first weeks are judged. */
  judgedListingWeeks: 13,
} as const;

/** A position uses the whole account and nothing but its stop closes it early. */
export const FORWARD_TEST_RISK: Readonly<PaperRiskConfig> = { riskPerTrade: 1, maxDailyLoss: 1, maxDrawdown: 1 };

/** Normal Futures costs on the live account; the decision doubles them in the replay. */
export const FORWARD_TEST_FEE_RATE = TAKER_FEE_RATES.USD_M_FUTURES;

/** The first Monday 00:00 UTC on or after `firstRun`, and never before the earliest start. */
export function getForwardTestStart(firstRun: Date): Date {
  const day = Math.ceil(Math.max(firstRun.getTime(), FORWARD_TEST.earliestStart) / DAY_MS) * DAY_MS;
  // 1970-01-01 was a Thursday, so Mondays are 4 days after a multiple of 7.
  const toMonday = (((4 - day / DAY_MS) % 7) + 7) % 7;
  return new Date(day + toMonday * DAY_MS);
}

export function getForwardTestEnd(startsAt: Date): Date {
  return new Date(startsAt.getTime() + FORWARD_TEST.weeks * WEEK_MS);
}

/** When coins are chosen: the start, then every 13 weeks while the test runs. */
export function getUniverseChoiceTimes(startsAt: Date): Date[] {
  const times: Date[] = [];
  for (let at = startsAt.getTime(); at < getForwardTestEnd(startsAt).getTime(); at += FORWARD_TEST.universeWeeks * WEEK_MS) {
    times.push(new Date(at));
  }
  return times;
}

export interface UniverseChoice {
  chosenAt: Date;
  symbols: readonly string[];
}

/**
 * The side of each coin for every Sunday ranking of the test. Daily closes come from hourly
 * candles; a ranking uses the coins chosen at the Monday right after it, and none is made for
 * the week after the test ends.
 */
export function buildForwardTestSides(
  startsAt: Date,
  choices: readonly UniverseChoice[],
  hourlyByCoin: ReadonlyMap<string, readonly Candle[]>,
): WeeklySides {
  const sides = new Map<number, ReadonlyMap<string, Exclude<PositionSide, "FLAT">>>();
  const end = getForwardTestEnd(startsAt).getTime();
  const sorted = [...choices].sort((left, right) => left.chosenAt.getTime() - right.chosenAt.getTime());
  sorted.forEach(({ chosenAt, symbols }, index) => {
    const from = chosenAt.getTime();
    const until = Math.min(sorted[index + 1]?.chosenAt.getTime() ?? end, end);
    const daily = new Map(
      symbols.map((symbol) => [symbol, aggregateCandles([...(hourlyByCoin.get(symbol) ?? [])], "1d")]),
    );
    for (const [time, chosen] of rankWeeklyLongShort(daily)) {
      // The ranking at a Sunday close decides the week that starts a millisecond later.
      if (time + 1 >= from && time + 1 < until && time + 1 >= startsAt.getTime()) {
        sides.set(time, chosen);
      }
    }
  });
  return sides;
}

/** The start of the first UTC day of trading. */
export function getListingDay(onboardAt: Date): number {
  return Math.floor(onboardAt.getTime() / DAY_MS) * DAY_MS;
}

/** A coin contract whose first UTC day of trading is within the test. */
export function isForwardTestListing(
  contract: { symbol: string; underlyingType: string; onboardAt: Date },
  startsAt: Date,
): boolean {
  const listed = getListingDay(contract.onboardAt);
  return (
    isCoinContract(contract.symbol, contract.underlyingType) &&
    listed >= startsAt.getTime() &&
    listed < getForwardTestEnd(startsAt).getTime()
  );
}

/**
 * A new account's lastProcessedOpenTime: two hours before its first possible order, so the hour
 * whose close decides that order is processed next, even when the worker comes back late.
 */
export function getStartingLastProcessedTime(firstOrderAt: number): Date {
  return new Date(firstOrderAt - 2 * HOUR_MS);
}
