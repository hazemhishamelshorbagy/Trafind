/**
 * What: Replays forward test 1's two portfolios over hourly history with the shared engine: the
 * same accounts, first hours, rankings, listings and limit of open positions as the live runner.
 * Why: The decision uses this replay at double costs, and it must open the same positions as the
 * live accounts (docs/strategy-research.md, forward test 1).
 */
import { defaultBacktestConfig, type BacktestConfig } from "../backtesting/backtest.config.js";
import { END_OF_BACKTEST_REASON, runBacktestEngine, type BacktestResult } from "../backtesting/backtest-engine.js";
import type { Candle } from "../backtesting/backtest.types.js";
import {
  createNewListingShortStrategy,
  getNewListingEntry,
  mayOpenNewListing,
} from "../strategies/new-listing-short.strategy.js";
import { createWeeklyLongShortStrategy, WEEKLY_LONG_SHORT } from "../strategies/weekly-long-short.strategy.js";
import {
  buildForwardTestSides,
  FORWARD_TEST,
  FORWARD_TEST_FEE_RATE,
  FORWARD_TEST_RISK,
  getForwardTestEnd,
  getListingDay,
  getStartingLastProcessedTime,
  isForwardTestListing,
  type UniverseChoice,
} from "./forward-test.js";
import type { SymbolRules } from "./symbol-rules.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The live accounts use the stored default slippage. */
export const FORWARD_TEST_SLIPPAGE_RATE = 0.0005;

/** Normal costs (1) as on the live accounts, or the doubled costs (2) that decide. */
export function getForwardTestConfig(costs: 0 | 1 | 2): BacktestConfig {
  return {
    ...defaultBacktestConfig,
    initialCapital: FORWARD_TEST.capitalPerCoin,
    feeRate: FORWARD_TEST_FEE_RATE * costs,
    slippageRate: FORWARD_TEST_SLIPPAGE_RATE * costs,
    ...FORWARD_TEST_RISK,
  };
}

export interface ReplayMarket {
  /** Hourly candles without gaps, for fills. */
  hourly: readonly Candle[];
  /** The hours that really traded, for the ranking; defaults to `hourly`. */
  ranked?: readonly Candle[];
  /** Every real funding event, by time. */
  funding: ReadonlyMap<number, number>;
  rules?: SymbolRules | null;
}

export interface ReplayAccount {
  symbol: string;
  /** The first hour the account processes; its close decides the first order. */
  from: number;
  /** Null when there are fewer than two hours to replay. */
  result: BacktestResult | null;
}

function replayAccount(
  market: ReplayMarket | undefined,
  from: number,
  through: number,
  strategy: Parameters<typeof runBacktestEngine>[0]["strategy"],
  config: BacktestConfig,
): BacktestResult | null {
  const candles = (market?.hourly ?? []).filter(({ openTime }) => openTime.getTime() >= from && openTime.getTime() < through);
  if (candles.length < 2 || candles[0].openTime.getTime() !== from) {
    return null;
  }
  return runBacktestEngine({ candles, strategy, config, rules: market?.rules ?? null, futures: { fundingRates: market!.funding } });
}

/** The first hour a new account processes, as the live runner sets it. */
const firstHour = (firstOrderAt: number) => getStartingLastProcessedTime(firstOrderAt).getTime() + HOUR_MS;

/**
 * Idea A up to `through` (exclusive, whole hours). Each coin has one account from the first choice
 * that holds it, as live, and an open position is closed at the last close.
 */
export function replayWeeklyLongShort(input: {
  startsAt: Date;
  through: number;
  choices: readonly UniverseChoice[];
  markets: ReadonlyMap<string, ReplayMarket>;
  config: BacktestConfig;
}): { capital: number; accounts: ReplayAccount[]; curve: { time: number; equity: number }[] } {
  const start = input.startsAt.getTime();
  const through = Math.min(input.through, getForwardTestEnd(input.startsAt).getTime());
  const choices = input.choices.filter(({ chosenAt }) => chosenAt.getTime() <= through);
  const sides = buildForwardTestSides(
    input.startsAt,
    choices,
    new Map([...input.markets].map(([symbol, market]) => [symbol, market.ranked ?? market.hourly])),
  );
  const firstChosen = new Map<string, number>();
  for (const { chosenAt, symbols } of [...choices].sort((left, right) => left.chosenAt.getTime() - right.chosenAt.getTime())) {
    for (const symbol of symbols) {
      if (!firstChosen.has(symbol)) {
        firstChosen.set(symbol, chosenAt.getTime());
      }
    }
  }
  const accounts = [...firstChosen].map(([symbol, chosenAt]): ReplayAccount => {
    const from = firstHour(chosenAt);
    const strategy = createWeeklyLongShortStrategy(symbol, sides, { outAfterStop: true });
    return { symbol, from, result: replayAccount(input.markets.get(symbol), from, through, strategy, input.config) };
  });

  const capital = 2 * WEEKLY_LONG_SHORT.hold * input.config.initialCapital;
  const values = accounts.map(({ result }) => new Map(result?.equityCurve.map(({ time, equity }) => [time.getTime(), equity]) ?? []));
  const last = accounts.map(() => input.config.initialCapital);
  const curve: { time: number; equity: number }[] = [];
  // The value at each day's last millisecond, from the Sunday close before the start.
  for (let time = start - 1; time < through; time += DAY_MS) {
    values.forEach((value, index) => {
      last[index] = value.get(time) ?? last[index];
    });
    curve.push({ time, equity: capital + last.reduce((sum, value) => sum + value - input.config.initialCapital, 0) });
  }
  return { capital, accounts, curve };
}

export interface ReplayListing extends ReplayAccount {
  listedDay: number;
  entry: number;
  /** Skipped because 20 were open; such an account never trades. */
  skipped: boolean;
}

/**
 * Idea B up to `through`: every new coin contract of the test whose entry hour has started, in
 * order of entry, skipped while 20 are open as the live runner counts them.
 */
export function replayNewListings(input: {
  startsAt: Date;
  through: number;
  contracts: readonly { symbol: string; underlyingType: string; onboardAt: Date }[];
  markets: ReadonlyMap<string, ReplayMarket>;
  config: BacktestConfig;
}): ReplayListing[] {
  const due = input.contracts
    .filter((contract) => isForwardTestListing(contract, input.startsAt))
    .map(({ symbol, onboardAt }) => ({ symbol, listedDay: getListingDay(onboardAt), entry: getNewListingEntry(getListingDay(onboardAt)) }))
    .filter(({ entry }) => entry <= input.through)
    .sort((left, right) => left.entry - right.entry || left.symbol.localeCompare(right.symbol));

  const listings: ReplayListing[] = [];
  for (const { symbol, listedDay, entry } of due) {
    // Live counts accounts holding or waiting to fill a position when it creates the next one.
    const open = listings.filter((listing) => !listing.skipped && isOpenAt(listing, entry)).length;
    const skipped = !mayOpenNewListing(open);
    const from = firstHour(entry);
    listings.push({
      symbol,
      listedDay,
      entry,
      from,
      skipped,
      result: skipped
        ? null
        : replayAccount(input.markets.get(symbol), from, input.through, createNewListingShortStrategy(listedDay), input.config),
    });
  }
  return listings;
}

/** Opened at or before `time`, and not closed by an hour that ended before it. */
function isOpenAt(listing: ReplayListing, time: number): boolean {
  if (listing.entry > time) {
    return false;
  }
  const exit = listing.result?.fills.find((fill) => fill.action === "BUY");
  return !exit || exit.reason === END_OF_BACKTEST_REASON || exit.candleOpenTime.getTime() >= time;
}
