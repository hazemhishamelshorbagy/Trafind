/**
 * What: Starts the worker, repairs initial history, schedules checks,
 * and handles graceful shutdown.
 *
 * Why: Coordinates market data collection, data repair, and Spot and
 * USDⓈ-M Futures paper trading, which stays gated until history is complete.
 */

// First: the modules below read these settings while they load.
import "./config/load-env.js";

import { prisma } from "@trafind/database";

import { repairMissingCandles } from "./services/data-repair.service.js";
import { startDataRepairScheduler } from "./schedulers/data-repair.scheduler.js";
import { connectBinanceWebSocket } from "./clients/binance-websocket.client.js";
import { processActivePaperAccountsForAllMarkets } from "./paper-trading/paper-trading.service.js";
import {
  isInitialHistoryComplete,
  setInitialHistoryComplete,
} from "./services/data-readiness.service.js";
import { createBacktestHistorySync } from "./services/backtest-history.service.js";
import { createFundingRateSync } from "./services/funding-rate.service.js";
import { createFuturesDataSync } from "./services/futures-data.service.js";
import { createNewsSync } from "./services/news.service.js";
import { createPortfolioDataSync } from "./services/portfolio-data.service.js";
import { createPortfolioRunner } from "./paper-trading/portfolio-runner.service.js";
import { createSymbolRulesSync } from "./services/symbol-rules.service.js";
import {
  CANDLE_COLLECTIONS,
  getHistoryStartTime,
  getRecentRepairStartTime,
} from "./config/candle-collection.js";
import { getTradingSymbols } from "./config/trading-symbol.js";
import { readCheckInHours } from "./daily/check-in.js";
import { createDailyTasks, readReportHour } from "./daily/daily-tasks.js";
import { readBackupConfig } from "./daily/database-backup.js";
import { alerter, log } from "./observability/index.js";

const FIVE_MINUTES = 5 * 60 * 1000;

/** Binance's archive lacks a few hours in two years. */
const MAX_MISSING_FUTURES_HOURS = 24;

const FULL_HISTORY_AUDIT_INTERVAL = 24 * 60 * 60 * 1000;

const SYMBOLS = getTradingSymbols();
const PAPER_COLLECTIONS = CANDLE_COLLECTIONS.filter(
  ({ requiredForPaper }) => requiredForPaper,
);
const BACKTEST_COLLECTIONS = CANDLE_COLLECTIONS.filter(
  ({ requiredForPaper }) => !requiredForPaper,
);
const syncBacktestHistory = createBacktestHistorySync({
  collections: BACKTEST_COLLECTIONS,
});
const syncFundingRates = createFundingRateSync();
const syncFuturesData = createFuturesDataSync({ shouldStop: () => isShuttingDown });
const syncNews = createNewsSync(SYMBOLS, { shouldStop: () => isShuttingDown });
const syncSymbolRules = createSymbolRulesSync();
const syncPortfolioData = createPortfolioDataSync();
const portfolioRunner = createPortfolioRunner();
const schedulerStops: (() => Promise<void>)[] = [];
let stopLiveFeeds: (() => void) | undefined;
let isShuttingDown = false;
let lastFullHistoryAuditAt = 0;
let hasRunPaperTrading = false;
const dailyTasksAbort = new AbortController();
const backupConfig = readBackupConfig(process.env);
const runDailyTasks = createDailyTasks({
  alerter,
  logger: log.child({ component: "daily" }),
  reportHour: readReportHour(process.env),
  checkInHours: readCheckInHours(process.env),
  backup: backupConfig,
  signal: dailyTasksAbort.signal,
  isReady: () => hasRunPaperTrading,
});
log.info("Worker starting", { symbols: SYMBOLS, alertsEnabled: alerter.enabled, backupsEnabled: backupConfig !== undefined });

/** Returns whether the history that paper trading depends on has no gaps. */
async function verifySymbolHistory(symbol: string, now: Date): Promise<boolean> {
  let complete = true;

  for (const collection of PAPER_COLLECTIONS) {
    const { interval, marketTypes } = collection;

    for (const marketType of marketTypes) {
      const { repaired, remaining } = await repairMissingCandles({
        symbol,
        interval,
        marketType,
        startTime: getHistoryStartTime(collection, now),
        endTime: now,
      });

      if (remaining > 0) {
        complete = false;
        log.warn("Initial history incomplete", {
          symbol,
          interval,
          marketType,
          missingCandles: remaining,
        });
      }

      if (repaired > 0) {
        log.info("Repaired candles", { symbol, interval, marketType, repaired });
      }
    }
  }

  return complete;
}

async function verifyInitialHistory(): Promise<void> {
  log.info("Checking historical data completeness");

  const now = new Date();

  for (const symbol of SYMBOLS) {
    const complete = await verifySymbolHistory(symbol, now);

    // Readiness is per symbol: gaps in one symbol do not block the others.
    setInitialHistoryComplete(complete, symbol);
    if (complete) {
      log.info("Initial history complete", { symbol });
    } else {
      await alerter.send({
        key: `history-incomplete:${symbol}`,
        severity: "warning",
        title: `${symbol} history incomplete; paper trading disabled for it until repaired`,
        details: { symbol },
      });
    }
  }

  lastFullHistoryAuditAt = Date.now();
}

function startLiveFeeds(): void {
  const liveFeeds = SYMBOLS.flatMap((symbol) =>
    PAPER_COLLECTIONS.flatMap(({ interval, marketTypes }) =>
      marketTypes.map((marketType) =>
        connectBinanceWebSocket({ symbol, interval, marketType }),
      ),
    ),
  );

  stopLiveFeeds = () => {
    log.info("Stopping Binance live feeds");

    for (const feed of liveFeeds) {
      feed.close();
    }
  };
}

async function repairRecentHistory(symbol: string): Promise<void> {
  const now = new Date();

  for (const { interval, marketTypes } of PAPER_COLLECTIONS) {
    for (const marketType of marketTypes) {
      await repairMissingCandles({
        symbol,
        interval,
        marketType,
        startTime: getRecentRepairStartTime(interval, now),
        endTime: now,
      });
    }
  }
}

/** Adds the newest candles of the timeframes used only by backtests. */
async function repairRecentBacktestHistory(symbol: string): Promise<void> {
  const now = new Date();

  for (const { interval, marketTypes } of BACKTEST_COLLECTIONS) {
    // The paper cycle already keeps these candles current.
    if (PAPER_COLLECTIONS.some((collection) => collection.interval === interval)) {
      continue;
    }

    for (const marketType of marketTypes) {
      if (isShuttingDown) {
        return;
      }

      try {
        await repairMissingCandles({
          symbol,
          interval,
          marketType,
          startTime: getRecentRepairStartTime(interval, now),
          endTime: now,
        });
      } catch (error) {
        log.warn("Backtest candle repair failed; retrying next cycle", {
          symbol,
          interval,
          marketType,
          error,
        });
      }
    }
  }
}

/**
 * Refreshes order rules before paper trading uses them. On failure the stored
 * rules stay in use; a symbol that never had any trades without rounding.
 */
async function refreshSymbolRules(): Promise<void> {
  for (const symbol of SYMBOLS) {
    for (const marketType of ["SPOT", "USD_M_FUTURES"] as const) {
      try {
        const result = await syncSymbolRules(symbol, marketType);

        if (result && result.status !== "TRADING") {
          await alerter.send({
            key: `symbol-status:${symbol}:${marketType}`,
            severity: "warning",
            title: `${symbol} is not open for trading on Binance`,
            details: { symbol, marketType, status: result.status },
          });
        }
      } catch (error) {
        await alerter.send({
          key: `symbol-rules-failed:${symbol}:${marketType}`,
          severity: "warning",
          title: `${symbol} order rules could not be refreshed`,
          details: { symbol, marketType, error },
        });
      }
    }
  }
}

/** Keeps the timeframes used only by backtests. Failures alert and are retried. */
async function refreshBacktestHistory(): Promise<void> {
  for (const symbol of SYMBOLS) {
    for await (const result of syncBacktestHistory(symbol)) {
      const { interval, marketType, repaired, missingCandles, error } = result;

      if (repaired > 0) {
        log.info("Repaired candles", { symbol, interval, marketType, repaired });
      }

      if (missingCandles !== 0) {
        await alerter.send({
          key: `backtest-history-incomplete:${symbol}:${marketType}:${interval}`,
          severity: "warning",
          title: `${symbol} ${interval} history is incomplete; only backtests are affected`,
          details: { symbol, interval, marketType, missingCandles, error },
        });
      }

      if (isShuttingDown) {
        return;
      }
    }
  }
}

/**
 * Stores funding history for every symbol. Failures only alert: candles and
 * paper trading do not depend on this table, and the next cycle retries.
 */
async function syncFundingHistory(): Promise<void> {
  for (const symbol of SYMBOLS) {
    if (isShuttingDown) {
      return;
    }

    try {
      const result = await syncFundingRates(symbol);

      if (result.saved > 0) {
        log.info("Funding history saved", {
          symbol,
          mode: result.mode,
          saved: result.saved,
          stored: result.stored,
          firstFundingTime: result.firstFundingTime,
          latestIntervalHours: result.latestIntervalHours,
        });
      }

      if (result.stored === 0 || result.gaps.length > 0) {
        await alerter.send({
          key: `funding-incomplete:${symbol}`,
          severity: "warning",
          title: `${symbol} funding history is incomplete`,
          details: {
            symbol,
            stored: result.stored,
            gaps: result.gaps.length,
            firstGapAfter: result.gaps[0]?.after,
          },
        });
      }
    } catch (error) {
      await alerter.send({
        key: `funding-sync-failed:${symbol}`,
        severity: "warning",
        title: `${symbol} funding history sync failed`,
        details: { symbol, error },
      });
    }
  }
}

async function runScheduledTasks(): Promise<void> {
  for (const symbol of SYMBOLS) {
    await repairRecentHistory(symbol);
  }

  // Retry unresolved gaps from the initial history range after each recent repair.
  if (
    !isInitialHistoryComplete() ||
    Date.now() - lastFullHistoryAuditAt >= FULL_HISTORY_AUDIT_INTERVAL
  ) {
    await verifyInitialHistory();
  }

  await refreshSymbolRules();

  // Process every symbol even if one fails, then report all failures.
  const errors: unknown[] = [];
  for (const symbol of SYMBOLS) {
    try {
      await processActivePaperAccountsForAllMarkets(symbol);
    } catch (error) {
      errors.push(error);
    }
  }
  hasRunPaperTrading = true;

  // Last, so a slow history download never delays this cycle's paper trading.
  await syncFundingHistory();

  if (errors.length === 1) {
    throw errors[0];
  }

  if (errors.length > 1) {
    throw new AggregateError(
      errors,
      `Paper trading failed for ${errors.length} symbols.`,
    );
  }
}

/** Runs on its own scheduler, so slow downloads never hold up a paper cycle. */
async function runBacktestDataTasks(): Promise<void> {
  await refreshBacktestHistory();

  for (const symbol of SYMBOLS) {
    await repairRecentBacktestHistory(symbol);
  }
}

/**
 * Keeps mark price, premium index, and open interest for research. A few hours
 * are missing at Binance itself, so only larger holes raise an alert.
 */
async function runFuturesDataTasks(): Promise<void> {
  for (const symbol of SYMBOLS) {
    for await (const result of syncFuturesData(symbol)) {
      const { series, saved, missingHours, rejectedDays, error } = result;

      if (saved > 0) {
        log.info("Futures data saved", { symbol, series, saved, missingHours });
      }

      if (
        missingHours === null ||
        missingHours > MAX_MISSING_FUTURES_HOURS ||
        rejectedDays.length > 0
      ) {
        await alerter.send({
          key: `futures-data-incomplete:${symbol}:${series}`,
          severity: "warning",
          title: `${symbol} Futures research data is incomplete; trading is not affected`,
          details: { symbol, series, missingHours, rejectedDays, error },
        });
      }
    }
  }
}

/**
 * Forward test 1: choose coins that are due, collect their data, then run the portfolios.
 * Separate from TRADING_SYMBOLS, so a failure here never touches the existing paper accounts.
 * Each step runs even when the one before failed, so stops are never held up by a data error.
 */
async function runPortfolioTasks(): Promise<void> {
  const errors: unknown[] = [];
  try {
    for (const { portfolio, chosenAt, symbols } of await portfolioRunner.prepare()) {
      log.info("Forward test coins chosen", { portfolio, chosenAt, symbols });
    }
  } catch (error) {
    errors.push(error);
  }
  try {
    await runPortfolioDataTasks();
  } catch (error) {
    errors.push(error);
  }
  for (const { portfolio, created, skippedListings, waitingFor, failures } of await portfolioRunner.run()) {
    if (created.length > 0) {
      log.info("Portfolio accounts created", { portfolio, symbols: created });
    }
    if (skippedListings.length > 0) {
      log.info("New contracts skipped: 20 already open", { portfolio, symbols: skippedListings });
    }
    if (waitingFor.length > 0) {
      await alerter.send({
        key: `portfolio-waiting:${portfolio}`,
        severity: "warning",
        title: `${portfolio} waits: candles of ${waitingFor.join(", ")} are incomplete`,
        details: { portfolio, waitingFor },
      });
    }
    for (const { symbol, error } of failures) {
      await alerter.send({
        key: `portfolio-failed:${portfolio}:${symbol}`,
        severity: "critical",
        title: `${portfolio} ${symbol} could not be processed`,
        details: { portfolio, symbol, error },
      });
    }
  }
  if (errors.length > 0) {
    throw new AggregateError(errors, "Forward test cycle had failures");
  }
}

async function runPortfolioDataTasks(): Promise<void> {
  const report = await syncPortfolioData();

  if (report.newContracts.length > 0) {
    log.info("New Futures contracts seen", { symbols: report.newContracts });
  }
  if (report.universeChosenAt) {
    log.info("Forward test coins chosen", { chosenAt: report.universeChosenAt, symbols: report.universe });
  }
  if (report.dropped.length > 0) {
    await alerter.send({
      key: "portfolio-data-too-many",
      severity: "warning",
      title: "Too many Futures contracts to follow; some are left out",
      details: { dropped: report.dropped },
    });
  }
  for (const { symbol, step, error } of report.failures) {
    await alerter.send({
      key: `portfolio-data-failed:${symbol}:${step}`,
      severity: "warning",
      title: `${symbol} forward test data (${step}) failed; existing accounts are not affected`,
      details: { symbol, step, error },
    });
  }
  for (const { symbol, interval, remaining } of report.missing) {
    await alerter.send({
      key: `portfolio-data-missing:${symbol}:${interval}`,
      severity: "warning",
      title: `${symbol} ${interval} Futures candles are missing after repair`,
      details: { symbol, interval, remaining },
    });
  }
}

/** Headlines are for people to read; trading never waits for them. */
async function runNewsTasks(): Promise<void> {
  for (const { source, saved, error } of await syncNews()) {
    if (saved > 0) {
      log.info("News saved", { source, saved });
    }
    if (error) {
      await alerter.send({
        key: `news-failed:${source}`,
        severity: "warning",
        title: `News from ${source} could not be read; trading is not affected`,
        details: { source, error },
      });
    }
  }
}

async function stopSchedulers(): Promise<void> {
  await Promise.all(schedulerStops.map((stop) => stop()));
}

async function startWorker(): Promise<void> {
  await verifyInitialHistory();

  if (isShuttingDown) {
    return;
  }

  startLiveFeeds();

  schedulerStops.push(startDataRepairScheduler({
    intervalMs: FIVE_MINUTES,
    task: runScheduledTasks,
    onError: (error) =>
      alerter.send({
        key: "scheduler-cycle-failed",
        severity: "critical",
        title: "Worker cycle failed (repair or paper trading)",
        details: { error },
      }),
  }));

  schedulerStops.push(startDataRepairScheduler({
    intervalMs: FIVE_MINUTES,
    task: runBacktestDataTasks,
    logger: log.child({ component: "backtest-data-scheduler" }),
    onError: (error) =>
      alerter.send({
        key: "backtest-data-cycle-failed",
        severity: "warning",
        title: "Backtest data cycle failed; paper trading is not affected",
        details: { error },
      }),
  }));

  schedulerStops.push(startDataRepairScheduler({
    intervalMs: FIVE_MINUTES,
    task: runFuturesDataTasks,
    logger: log.child({ component: "futures-data-scheduler" }),
    onError: (error) =>
      alerter.send({
        key: "futures-data-cycle-failed",
        severity: "warning",
        title: "Futures data cycle failed; trading is not affected",
        details: { error },
      }),
  }));

  schedulerStops.push(startDataRepairScheduler({
    intervalMs: FIVE_MINUTES,
    task: runPortfolioTasks,
    logger: log.child({ component: "portfolio-scheduler" }),
    onError: (error) =>
      alerter.send({
        key: "portfolio-cycle-failed",
        severity: "warning",
        title: "Forward test cycle failed; existing accounts are not affected",
        details: { error },
      }),
  }));

  schedulerStops.push(startDataRepairScheduler({
    intervalMs: FIVE_MINUTES,
    task: runNewsTasks,
    logger: log.child({ component: "news-scheduler" }),
    onError: (error) =>
      alerter.send({
        key: "news-cycle-failed",
        severity: "warning",
        title: "News cycle failed; trading is not affected",
        details: { error },
      }),
  }));

  schedulerStops.push(startDataRepairScheduler({
    intervalMs: FIVE_MINUTES,
    task: runDailyTasks,
    logger: log.child({ component: "daily-scheduler" }),
    onError: (error) =>
      alerter.send({
        key: "daily-tasks-failed",
        severity: "warning",
        title: "The daily report or check-in failed; trading is not affected",
        details: { error },
      }),
  }));

  log.info("Worker started");
}

// Graceful shutdown.
async function shutdown(): Promise<void> {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  dailyTasksAbort.abort();

  log.info("Worker shutting down");

  try {
    // Stop new scheduled executions and wait for the current tasks.
    await stopSchedulers();

    // Stop Binance WebSocket connections.
    stopLiveFeeds?.();

    // Disconnect Prisma after background work has stopped.
    await prisma.$disconnect();

    log.info("Worker stopped");

    process.exit(0);
  } catch (error) {
    log.error("Worker shutdown failed", { error });

    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown();
});

process.on("SIGTERM", () => {
  void shutdown();
});

// Start application.
void startWorker().catch(async (error) => {
  await alerter.send({
    key: "worker-startup-failed",
    severity: "critical",
    title: "Worker failed to start",
    details: { error },
  });

  stopLiveFeeds?.();

  try {
    await stopSchedulers();
    await prisma.$disconnect();
  } finally {
    process.exit(1);
  }
});
