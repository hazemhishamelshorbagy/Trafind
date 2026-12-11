/**
 * What: Keeps the data forward test 1 needs: every Futures contract and its listing time,
 * the 20 coins chosen by volume, and hourly and daily candles, funding and order rules for
 * those coins and for every contract listed in the last 95 days.
 * Why: The portfolio trades coins that change, unlike the fixed TRADING_SYMBOLS. It runs on its
 * own scheduler, so a slow download never holds up the existing paper accounts.
 */
import {
  chooseLongShortUniverse,
  isCoinContract,
  LONG_SHORT_UNIVERSE,
  type UniverseCandidate,
} from "@trafind/trading-core";
import {
  findFuturesContracts,
  findLatestFuturesUniverse,
  findOpenPortfolioSymbols,
  saveFuturesContracts,
  saveFuturesUniverse,
} from "@trafind/database";
import { fetchFuturesContracts, type FuturesContractInfo } from "../clients/binance-exchange-info.client.js";
import { getKlines } from "../clients/binance.client.js";
import type { BinanceInterval } from "../types/market.types.js";
import { repairMissingCandles } from "./data-repair.service.js";
import { createFundingRateSync } from "./funding-rate.service.js";
import { collectAndSaveHistoricalData } from "./historical-data.service.js";
import { createSymbolRulesSync } from "./symbol-rules.service.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Enough daily closes for the 21-day ranking, with room for the worker being off. */
export const PORTFOLIO_HISTORY_DAYS = 60;
/** A new contract is followed for its 90-day short, from its listing day, with a few days to spare. */
export const LISTING_FOLLOW_DAYS = 95;
/** Requests stay well inside Binance's limits even when listings are frequent. */
export const MAX_PORTFOLIO_SYMBOLS = 80;
const VOLUME_FETCH_CONCURRENCY = 5;

export interface StoredContract {
  symbol: string;
  underlyingType: string;
  onboardAt: Date;
  status: string;
}

export interface PortfolioDataDependencies {
  fetchContracts: () => Promise<FuturesContractInfo[]>;
  saveContracts: (contracts: FuturesContractInfo[], seenAt: Date) => Promise<string[]>;
  findContracts: () => Promise<StoredContract[]>;
  findUniverse: (at: Date) => Promise<{ chosenAt: Date | null; symbols: string[] }>;
  saveUniverse: (chosenAt: Date, entries: { symbol: string; medianVolume: string }[]) => Promise<number>;
  /** Coins of portfolio accounts still holding or waiting to fill a position. */
  findOpenSymbols: () => Promise<string[]>;
  /** USDT volume of each full UTC day in [start, end), oldest first. */
  fetchDailyVolumes: (symbol: string, start: number, end: number) => Promise<number[]>;
  collect: typeof collectAndSaveHistoricalData;
  repair: typeof repairMissingCandles;
  syncFunding: (symbol: string) => Promise<unknown>;
  syncRules: (symbol: string) => Promise<unknown>;
  now: () => Date;
}

export interface PortfolioDataReport {
  /** Contracts seen for the first time in this cycle. */
  newContracts: string[];
  /** Set when a choice of coins was made in this cycle. */
  universeChosenAt: Date | null;
  /** The chosen coins in use. */
  universe: string[];
  /** Every symbol followed in this cycle: the chosen coins and recent listings. */
  symbols: string[];
  /** Left out because the list was longer than MAX_PORTFOLIO_SYMBOLS. */
  dropped: string[];
  failures: { symbol: string; step: string; error: unknown }[];
  /** Candles still missing after the daily repair. */
  missing: { symbol: string; interval: BinanceInterval; remaining: number }[];
}

export async function readDailyVolumes(symbol: string, start: number, end: number): Promise<number[]> {
  const klines = await getKlines({
    symbol,
    interval: "1d",
    marketType: "USD_M_FUTURES",
    startTime: start,
    endTime: end - 1,
    limit: Math.ceil((end - start) / DAY_MS) + 1,
  });
  return klines.filter(([openTime, , , , , , closeTime]) => openTime >= start && closeTime < end).map((kline) => Number(kline[7]));
}

/** Monday 00:00 UTC at or before `time`. */
export function mondayBefore(time: Date): Date {
  const day = Math.floor(time.getTime() / DAY_MS) * DAY_MS;
  // 1970-01-01 was a Thursday, so Mondays are 4 days after a multiple of 7.
  const sinceMonday = ((day / DAY_MS - 4) % 7 + 7) % 7;
  return new Date(day - sinceMonday * DAY_MS);
}

/** Coin contracts that trade now and were listed within LISTING_FOLLOW_DAYS, newest first. */
export function recentListings(contracts: StoredContract[], now: Date): string[] {
  return contracts
    .filter(
      ({ symbol, underlyingType, onboardAt, status }) =>
        isCoinContract(symbol, underlyingType) &&
        status === "TRADING" &&
        onboardAt.getTime() <= now.getTime() &&
        now.getTime() - onboardAt.getTime() < LISTING_FOLLOW_DAYS * DAY_MS,
    )
    .sort((left, right) => right.onboardAt.getTime() - left.onboardAt.getTime())
    .map(({ symbol }) => symbol);
}

/** The coins with the highest median volume over the 30 full days before `chosenAt`. */
export async function chooseAndSaveUniverse(
  deps: Pick<PortfolioDataDependencies, "fetchDailyVolumes" | "saveUniverse">,
  contracts: StoredContract[],
  chosenAt: Date,
): Promise<string[]> {
  const end = chosenAt.getTime();
  const start = end - LONG_SHORT_UNIVERSE.volumeDays * DAY_MS;
  const eligible = contracts.filter(
    ({ symbol, underlyingType, onboardAt, status }) =>
      isCoinContract(symbol, underlyingType) &&
      status === "TRADING" &&
      end - onboardAt.getTime() >= LONG_SHORT_UNIVERSE.minimumDays * DAY_MS,
  );
  const candidates: UniverseCandidate[] = [];
  for (let index = 0; index < eligible.length; index += VOLUME_FETCH_CONCURRENCY) {
    const batch = eligible.slice(index, index + VOLUME_FETCH_CONCURRENCY);
    // One failure fails the whole choice: a choice made without a coin would be wrong.
    candidates.push(
      ...(await Promise.all(
        batch.map(async ({ symbol, onboardAt }) => ({
          symbol,
          dailyVolumes: await deps.fetchDailyVolumes(symbol, start, end),
          tradingDays: Math.floor((end - onboardAt.getTime()) / DAY_MS),
        })),
      )),
    );
  }
  const chosen = chooseLongShortUniverse(candidates);
  if (chosen.length < LONG_SHORT_UNIVERSE.size) {
    throw new Error(`Only ${chosen.length} coins could be chosen`);
  }
  await deps.saveUniverse(
    chosenAt,
    chosen.map(({ symbol, medianVolume }) => ({ symbol, medianVolume: String(medianVolume) })),
  );
  return chosen.map(({ symbol }) => symbol);
}

export function createPortfolioDataSync(overrides: Partial<PortfolioDataDependencies> = {}) {
  const syncFundingRates = createFundingRateSync();
  const syncSymbolRules = createSymbolRulesSync();
  const deps: PortfolioDataDependencies = {
    fetchContracts: fetchFuturesContracts,
    saveContracts: saveFuturesContracts,
    findContracts: findFuturesContracts,
    findUniverse: findLatestFuturesUniverse,
    saveUniverse: saveFuturesUniverse,
    fetchDailyVolumes: readDailyVolumes,
    findOpenSymbols: findOpenPortfolioSymbols,
    collect: collectAndSaveHistoricalData,
    repair: repairMissingCandles,
    syncFunding: syncFundingRates,
    syncRules: (symbol) => syncSymbolRules(symbol, "USD_M_FUTURES"),
    now: () => new Date(),
    ...overrides,
  };
  let contractsCheckedHour: number | null = null;
  const doneAt = new Map<string, number>();

  /** Runs `step` once per period (hour or day) for a key, and records failures. */
  async function once(key: string, period: number, step: () => Promise<void>) {
    if (doneAt.get(key) === period) {
      return;
    }
    await step();
    doneAt.set(key, period);
  }

  return async function syncPortfolioData(): Promise<PortfolioDataReport> {
    const now = deps.now();
    const hour = Math.floor(now.getTime() / HOUR_MS);
    const day = Math.floor(now.getTime() / DAY_MS);
    const report: PortfolioDataReport = {
      newContracts: [],
      universeChosenAt: null,
      universe: [],
      symbols: [],
      dropped: [],
      failures: [],
      missing: [],
    };

    if (contractsCheckedHour !== hour) {
      report.newContracts = await deps.saveContracts(await deps.fetchContracts(), now);
      contractsCheckedHour = hour;
    }
    const contracts = await deps.findContracts();

    let { symbols: universe } = await deps.findUniverse(now);
    if (universe.length === 0) {
      // Until the test fixes its own choice, the latest Monday's lets history build up.
      const chosenAt = mondayBefore(now);
      universe = await chooseAndSaveUniverse(deps, contracts, chosenAt);
      report.universeChosenAt = chosenAt;
    }

    report.universe = universe;
    const wanted = [...new Set([...universe, ...(await deps.findOpenSymbols()), ...recentListings(contracts, now)])];
    report.symbols = wanted.slice(0, MAX_PORTFOLIO_SYMBOLS);
    report.dropped = wanted.slice(MAX_PORTFOLIO_SYMBOLS);
    const onboard = new Map(contracts.map(({ symbol, onboardAt }) => [symbol, onboardAt.getTime()]));

    for (const symbol of report.symbols) {
      const historyStart = Math.max(
        now.getTime() - PORTFOLIO_HISTORY_DAYS * DAY_MS,
        Math.ceil((onboard.get(symbol) ?? 0) / DAY_MS) * DAY_MS,
      );
      const run = async (step: string, period: number, task: () => Promise<void>) => {
        try {
          await once(`${symbol}:${step}`, period, task);
        } catch (error) {
          report.failures.push({ symbol, step, error });
        }
      };

      for (const interval of ["1h", "1d"] as const) {
        await run(interval, interval === "1h" ? hour : day, async () => {
          await deps.collect({
            symbol,
            interval,
            marketType: "USD_M_FUTURES",
            startTime: historyStart,
            endTime: now.getTime(),
          });
        });
        await run(`repair-${interval}`, day, async () => {
          const { remaining } = await deps.repair({
            symbol,
            interval,
            marketType: "USD_M_FUTURES",
            startTime: new Date(historyStart),
            endTime: now,
          });
          if (remaining > 0) {
            report.missing.push({ symbol, interval, remaining });
          }
        });
      }
      await run("funding", hour, async () => {
        await deps.syncFunding(symbol);
      });
      await run("rules", day, async () => {
        await deps.syncRules(symbol);
      });
    }
    return report;
  };
}
