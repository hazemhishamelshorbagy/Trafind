/**
 * What: Starts the worker, repairs initial history, schedules checks,
 * and handles graceful shutdown.
 *
 * Why: Coordinates market data collection, data repair, and Spot and
 * USDⓈ-M Futures paper trading, which stays gated until history is complete.
 */

import { prisma } from "@trafind/database";

import { repairMissingCandles } from "./services/data-repair.service.js";
import { startDataRepairScheduler } from "./schedulers/data-repair.scheduler.js";
import { connectBinanceWebSocket } from "./clients/binance-websocket.client.js";
import { processActivePaperAccountsForAllMarkets } from "./paper-trading/paper-trading.service.js";
import {
  isInitialHistoryComplete,
  setInitialHistoryComplete,
} from "./services/data-readiness.service.js";
import { createFundingRateSync } from "./services/funding-rate.service.js";
import { createSymbolRulesSync } from "./services/symbol-rules.service.js";
import { getTradingSymbols } from "./config/trading-symbol.js";
import { alerter, log } from "./observability/index.js";

const FIVE_MINUTES = 5 * 60 * 1000;

const LOOKBACK_HOURS = 24;

const INITIAL_HISTORY_DAYS = 30;
const FULL_HISTORY_AUDIT_INTERVAL = 24 * 60 * 60 * 1000;

const SYMBOLS = getTradingSymbols();
const syncFundingRates = createFundingRateSync();
const syncSymbolRules = createSymbolRulesSync();
let stopScheduler: (() => Promise<void>) | undefined;
let stopLiveFeeds: (() => void) | undefined;
let isShuttingDown = false;
let lastFullHistoryAuditAt = 0;
log.info("Worker starting", { symbols: SYMBOLS, alertsEnabled: alerter.enabled });

async function verifySymbolHistory(
  symbol: string,
  startTime: Date,
  endTime: Date,
): Promise<boolean> {
  let complete = true;

  // Repair Spot 1-minute history.
  const spotMinuteResult = await repairMissingCandles({
    symbol,
    interval: "1m",
    marketType: "SPOT",
    startTime,
    endTime
  });

  if (spotMinuteResult.remaining > 0) {
    complete = false;
    log.warn("Initial Spot M1 history incomplete", {
      symbol,
      missingCandles: spotMinuteResult.remaining,
    });
  }

  if (spotMinuteResult.repaired > 0) {
    log.info("Repaired Spot M1 candles", { symbol, repaired: spotMinuteResult.repaired });
  }

  // Repair hourly history for both market types.
  for (const marketType of ["SPOT", "USD_M_FUTURES"] as const) {
    const hourlyResult = await repairMissingCandles({
      symbol,
      interval: "1h",
      marketType,
      startTime,
      endTime
    });

    if (hourlyResult.remaining > 0) {
      complete = false;
      log.warn("Initial H1 history incomplete", {
        symbol,
        marketType,
        missingCandles: hourlyResult.remaining,
      });
    }

    if (hourlyResult.repaired > 0) {
      log.info("Repaired H1 candles", { symbol, marketType, repaired: hourlyResult.repaired });
    }
  }

  return complete;
}

async function verifyInitialHistory(): Promise<void> {
  log.info("Checking historical data completeness");

  const endTime = new Date();

  const startTime = new Date(
    endTime.getTime()
      - INITIAL_HISTORY_DAYS * 24 * 60 * 60 * 1000
  );

  for (const symbol of SYMBOLS) {
    const complete = await verifySymbolHistory(symbol, startTime, endTime);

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
  const liveFeeds = SYMBOLS.flatMap((symbol) => [
    connectBinanceWebSocket({
      symbol,
      interval: "1m",
      marketType: "SPOT"
    }),

    connectBinanceWebSocket({
      symbol,
      interval: "1h",
      marketType: "SPOT"
    }),

    connectBinanceWebSocket({
      symbol,
      interval: "1h",
      marketType: "USD_M_FUTURES"
    })
  ]);

  stopLiveFeeds = () => {
    log.info("Stopping Binance live feeds");

    for (const feed of liveFeeds) {
      feed.close();
    }
  };
}

async function repairRecentHistory(symbol: string): Promise<void> {
  const repairEndTime = new Date();
  const repairStartTime = new Date(
    repairEndTime.getTime() - LOOKBACK_HOURS * 60 * 60 * 1000,
  );

  await repairMissingCandles({
    symbol,
    interval: "1m",
    marketType: "SPOT",
    startTime: repairStartTime,
    endTime: repairEndTime,
  });

  for (const marketType of ["SPOT", "USD_M_FUTURES"] as const) {
    await repairMissingCandles({
      symbol,
      interval: "1h",
      marketType,
      startTime: repairStartTime,
      endTime: repairEndTime,
    });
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
      } else if (
        result.latestIntervalHours !== null &&
        result.latestIntervalHours !== 8
      ) {
        await alerter.send({
          key: `funding-interval:${symbol}`,
          severity: "warning",
          title: `${symbol} does not pay funding every 8 hours; paper Futures only charges it at 00, 08 and 16 UTC`,
          details: { symbol, intervalHours: result.latestIntervalHours },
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

  // Last, so a slow history download never delays paper trading.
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

async function startWorker(): Promise<void> {
  await verifyInitialHistory();

  if (isShuttingDown) {
    return;
  }

  startLiveFeeds();

  stopScheduler = startDataRepairScheduler({
    intervalMs: FIVE_MINUTES,
    task: runScheduledTasks,
    onError: (error) =>
      alerter.send({
        key: "scheduler-cycle-failed",
        severity: "critical",
        title: "Worker cycle failed (repair or paper trading)",
        details: { error },
      }),
  });

  log.info("Worker started");
}

// Graceful shutdown.
async function shutdown(): Promise<void> {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  log.info("Worker shutting down");

  try {
    // Stop new scheduled executions and wait for the current task.
    await stopScheduler?.();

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
    await stopScheduler?.();
    await prisma.$disconnect();
  } finally {
    process.exit(1);
  }
});
