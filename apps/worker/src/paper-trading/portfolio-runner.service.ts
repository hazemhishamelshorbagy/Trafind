/**
 * What: Runs forward test 1's paper portfolios every hour. Idea A ranks the chosen coins each
 * Sunday and holds the 4 strongest long and the 4 weakest short; idea B sells each new coin
 * contract after its first full day. Every coin has an ordinary paper account.
 * Why: The portfolio decides across coins, but each fill must go through the same
 * processAccount (and so processPaperCandle) as every other account and as the replay.
 */
import {
  createPortfolioAccount,
  findCandlesByTimeRange,
  findFuturesContracts,
  findFuturesUniverseAt,
  findPortfolioAccounts,
  findPortfoliosToRun,
  saveFuturesUniverse,
  type CreatePortfolioAccountInput,
} from "@trafind/database";
import {
  buildForwardTestSides,
  createNewListingShortStrategy,
  createWeeklyLongShortStrategy,
  FORWARD_TEST_FEE_RATE,
  FORWARD_TEST_RISK,
  getListingDay,
  getNewListingEntry,
  getStartingLastProcessedTime,
  getUniverseChoiceTimes,
  isForwardTestListing,
  mayOpenNewListing,
  type Candle,
  type Strategy,
  type UniverseChoice,
} from "@trafind/trading-core";
import { chooseAndSaveUniverse, readDailyVolumes } from "../services/portfolio-data.service.js";
import { processAccount, type PaperAccountRecord } from "./paper-trading.service.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** History the weekly ranking needs before a decision: 21 days and one to spare. */
const RANKING_HISTORY_MS = 22 * DAY_MS;

export interface PortfolioRecord {
  id: string;
  name: string;
  idea: "WEEKLY_LONG_SHORT" | "NEW_LISTING_SHORT";
  status: "ACTIVE" | "PAUSED";
  capitalPerCoin: unknown;
  startsAt: Date | null;
}

export interface ContractRecord {
  symbol: string;
  underlyingType: string;
  onboardAt: Date;
  status: string;
}

export interface PortfolioRunnerDependencies {
  findPortfolios: () => Promise<PortfolioRecord[]>;
  findAccounts: (portfolioId: string) => Promise<PaperAccountRecord[]>;
  createAccount: (input: CreatePortfolioAccountInput) => Promise<unknown>;
  findContracts: () => Promise<ContractRecord[]>;
  findUniverseAt: (chosenAt: Date) => Promise<string[]>;
  chooseUniverse: (contracts: ContractRecord[], chosenAt: Date) => Promise<string[]>;
  /** Hourly Futures candles opening in [start, end), oldest first. */
  findHourly: (symbol: string, start: Date, end: Date) => Promise<Candle[]>;
  process: (account: PaperAccountRecord, strategy: Strategy, allowStrategyActions: boolean) => Promise<void>;
  now: () => Date;
}

export interface PortfolioRunReport {
  portfolio: string;
  /** Accounts created in this run. */
  created: string[];
  /** New contracts not sold because 20 were already open. */
  skippedListings: string[];
  /** Set when the run waited because a chosen coin's candles were incomplete. */
  waitingFor: string[];
  failures: { symbol: string; error: unknown }[];
}

const toNumber = (value: unknown) => Number(value);

async function readHourly(symbol: string, start: Date, end: Date): Promise<Candle[]> {
  const rows = await findCandlesByTimeRange(symbol, "H1", start, end, "USD_M_FUTURES");
  return rows.map((row) => ({
    openTime: row.openTime,
    closeTime: row.closeTime,
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: Number(row.volume),
  }));
}

/** Whether `candles` hold every hour opening in [from, through]. */
export function hasEveryHour(candles: readonly Candle[], from: number, through: number): boolean {
  const first = Math.ceil(from / HOUR_MS) * HOUR_MS;
  if (through < first) {
    return true;
  }
  const times = new Set(candles.map(({ openTime }) => openTime.getTime()));
  for (let time = first; time <= through; time += HOUR_MS) {
    if (!times.has(time)) {
      return false;
    }
  }
  return true;
}

export function createPortfolioRunner(overrides: Partial<PortfolioRunnerDependencies> = {}) {
  const deps: PortfolioRunnerDependencies = {
    findPortfolios: findPortfoliosToRun as unknown as PortfolioRunnerDependencies["findPortfolios"],
    findAccounts: findPortfolioAccounts,
    createAccount: createPortfolioAccount,
    findContracts: findFuturesContracts,
    findUniverseAt: findFuturesUniverseAt,
    chooseUniverse: (contracts, chosenAt) =>
      chooseAndSaveUniverse({ fetchDailyVolumes: readDailyVolumes, saveUniverse: saveFuturesUniverse }, contracts, chosenAt),
    findHourly: readHourly,
    process: (account, strategy, allow) => processAccount(account, strategy, "1h", allow, FORWARD_TEST_RISK),
    now: () => new Date(),
    ...overrides,
  };

  const isRunning = (account: PaperAccountRecord) => account.status === "ACTIVE" || toNumber(account.assetQuantity) !== 0;

  async function processAll(
    report: PortfolioRunReport,
    portfolio: PortfolioRecord,
    accounts: PaperAccountRecord[],
    strategyFor: (account: PaperAccountRecord) => Strategy | null,
  ) {
    for (const account of accounts.filter(isRunning)) {
      const strategy = strategyFor(account);
      if (!strategy) {
        continue;
      }
      try {
        await deps.process(account, strategy, portfolio.status === "ACTIVE" && account.status === "ACTIVE");
      } catch (error) {
        report.failures.push({ symbol: account.symbol, error });
      }
    }
  }

  async function runWeekly(portfolio: PortfolioRecord, startsAt: Date, report: PortfolioRunReport) {
    const now = deps.now();
    const choices: UniverseChoice[] = [];
    for (const chosenAt of getUniverseChoiceTimes(startsAt).filter((time) => time <= now)) {
      const symbols = await deps.findUniverseAt(chosenAt);
      if (symbols.length === 0) {
        throw new Error(`The coins for ${chosenAt.toISOString()} have not been chosen`);
      }
      choices.push({ chosenAt, symbols });
    }
    const current = choices.at(-1);
    if (!current) {
      return;
    }

    let accounts = await deps.findAccounts(portfolio.id);
    const owned = new Set(accounts.map(({ symbol }) => symbol));
    for (const symbol of current.symbols.filter((coin) => !owned.has(coin))) {
      await deps.createAccount({
        portfolioId: portfolio.id,
        name: `${portfolio.name} ${symbol}`,
        symbol,
        strategyName: "Weekly long-short",
        initialCapital: toNumber(portfolio.capitalPerCoin),
        feeRate: FORWARD_TEST_FEE_RATE,
        lastProcessedOpenTime: getStartingLastProcessedTime(current.chosenAt.getTime()),
      });
      report.created.push(symbol);
    }
    if (report.created.length > 0) {
      accounts = await deps.findAccounts(portfolio.id);
    }

    // Every decision from the earliest unprocessed hour needs the 21 days before it.
    const earliest = Math.min(
      now.getTime(),
      ...accounts.filter(isRunning).map(({ lastProcessedOpenTime }) => lastProcessedOpenTime?.getTime() ?? now.getTime()),
    );
    const from = new Date(earliest - RANKING_HISTORY_MS);
    const lastClosedOpen = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS - HOUR_MS;
    const coins = [...new Set(choices.flatMap(({ symbols }) => symbols))];
    const hourly = new Map<string, Candle[]>();
    for (const symbol of coins) {
      hourly.set(symbol, await deps.findHourly(symbol, from, new Date(lastClosedOpen + HOUR_MS)));
    }
    // A ranking silently leaves out a coin without data, and its decisions cannot be undone.
    report.waitingFor = current.symbols.filter(
      (symbol) => !hasEveryHour(hourly.get(symbol) ?? [], from.getTime(), lastClosedOpen),
    );
    if (report.waitingFor.length > 0) {
      return;
    }

    const sides = buildForwardTestSides(startsAt, choices, hourly);
    await processAll(report, portfolio, accounts, ({ symbol }) =>
      createWeeklyLongShortStrategy(symbol, sides, { outAfterStop: true }),
    );
  }

  async function runListings(portfolio: PortfolioRecord, startsAt: Date, report: PortfolioRunReport) {
    const now = deps.now();
    const listings = (await deps.findContracts()).filter((contract) => isForwardTestListing(contract, startsAt));
    const listedDay = new Map(listings.map((contract) => [contract.symbol, getListingDay(contract.onboardAt)]));
    let accounts = await deps.findAccounts(portfolio.id);
    const owned = new Set(accounts.map(({ symbol }) => symbol));
    let open = accounts.filter((account) => toNumber(account.assetQuantity) !== 0 || account.pendingAction !== null).length;

    const due = listings
      .filter(({ symbol }) => !owned.has(symbol))
      .map(({ symbol }) => ({ symbol, entry: getNewListingEntry(listedDay.get(symbol)!) }))
      .filter(({ entry }) => entry <= now.getTime())
      .sort((left, right) => left.entry - right.entry || left.symbol.localeCompare(right.symbol));
    for (const { symbol, entry } of due) {
      const skipped = !mayOpenNewListing(open);
      // A skipped contract keeps a paused account, so it is never opened later.
      await deps.createAccount({
        portfolioId: portfolio.id,
        name: `${portfolio.name} ${symbol}`,
        symbol,
        strategyName: "New listing short",
        initialCapital: toNumber(portfolio.capitalPerCoin),
        feeRate: FORWARD_TEST_FEE_RATE,
        lastProcessedOpenTime: getStartingLastProcessedTime(entry),
        status: skipped ? "PAUSED" : "ACTIVE",
      });
      if (skipped) {
        report.skippedListings.push(symbol);
      } else {
        report.created.push(symbol);
        open += 1;
      }
    }
    if (due.length > 0) {
      accounts = await deps.findAccounts(portfolio.id);
    }

    await processAll(report, portfolio, accounts, ({ symbol }) => {
      const day = listedDay.get(symbol);
      return day === undefined ? null : createNewListingShortStrategy(day);
    });
  }

  return {
    /**
     * Makes each choice of coins that is due and missing, before the data cycle, so the data
     * for new coins is collected in the same run.
     */
    async prepare(): Promise<{ portfolio: string; chosenAt: Date; symbols: string[] }[]> {
      const now = deps.now();
      const made: { portfolio: string; chosenAt: Date; symbols: string[] }[] = [];
      for (const portfolio of await deps.findPortfolios()) {
        if (portfolio.idea !== "WEEKLY_LONG_SHORT" || !portfolio.startsAt) {
          continue;
        }
        for (const chosenAt of getUniverseChoiceTimes(portfolio.startsAt).filter((time) => time <= now)) {
          if ((await deps.findUniverseAt(chosenAt)).length === 0) {
            const symbols = await deps.chooseUniverse(await deps.findContracts(), chosenAt);
            made.push({ portfolio: portfolio.name, chosenAt, symbols });
          }
        }
      }
      return made;
    },

    /** Processes every portfolio's accounts; one portfolio failing never stops another. */
    async run(): Promise<PortfolioRunReport[]> {
      const reports: PortfolioRunReport[] = [];
      for (const portfolio of await deps.findPortfolios()) {
        const startsAt = portfolio.startsAt;
        if (!startsAt) {
          continue;
        }
        const report: PortfolioRunReport = { portfolio: portfolio.name, created: [], skippedListings: [], waitingFor: [], failures: [] };
        reports.push(report);
        try {
          if (portfolio.idea === "WEEKLY_LONG_SHORT") {
            await runWeekly(portfolio, startsAt, report);
          } else {
            await runListings(portfolio, startsAt, report);
          }
        } catch (error) {
          report.failures.push({ symbol: "*", error });
        }
      }
      return reports;
    },
  };
}
