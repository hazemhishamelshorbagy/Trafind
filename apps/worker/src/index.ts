/**
 * What: Starts the worker, repairs initial history, schedules checks,
 * and handles graceful shutdown.
 *
 * Why: Coordinates market data collection, data repair, and Spot
 * paper trading while keeping Futures paper trading disabled.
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
import { getTradingSymbol } from "./config/trading-symbol.js";

const FIVE_MINUTES = 5 * 60 * 1000;

const LOOKBACK_HOURS = 24;

const INITIAL_HISTORY_DAYS = 30;
const FULL_HISTORY_AUDIT_INTERVAL = 24 * 60 * 60 * 1000;

const SYMBOL = getTradingSymbol();
let stopScheduler: (() => Promise<void>) | undefined;
let stopLiveFeeds: (() => void) | undefined;
let isShuttingDown = false;
let lastFullHistoryAuditAt = 0;
console.log("Trafind Worker starting...");

async function verifyInitialHistory(): Promise<void> {
  console.log("Checking historical data completeness...");
  let complete = true;

  const endTime = new Date();

  const startTime = new Date(
    endTime.getTime()
      - INITIAL_HISTORY_DAYS * 24 * 60 * 60 * 1000
  );

  // Repair Spot 1-minute history.
  const spotMinuteResult = await repairMissingCandles({
    symbol: SYMBOL,
    interval: "1m",
    marketType: "SPOT",
    startTime,
    endTime
  });

  if (spotMinuteResult.remaining > 0) {
    complete = false;
    console.warn(
      `Initial Spot M1 data check incomplete. ${spotMinuteResult.remaining} candles still missing. Starting in degraded mode.`
    );
  }

  if (spotMinuteResult.repaired > 0) {
    console.log(`${spotMinuteResult.repaired} Spot M1 candles repaired.`);
  }

  // Repair hourly history for both market types.
  for (const marketType of ["SPOT", "USD_M_FUTURES"] as const) {
    const hourlyResult = await repairMissingCandles({
      symbol: SYMBOL,
      interval: "1h",
      marketType,
      startTime,
      endTime
    });

    if (hourlyResult.remaining > 0) {
      complete = false;
      console.warn(
        `Initial ${marketType} H1 data check incomplete. ${hourlyResult.remaining} candles still missing. Starting in degraded mode.`
      );
    }

    if (hourlyResult.repaired > 0) {
      console.log(`${hourlyResult.repaired} ${marketType} H1 candles repaired.`);
    }
  }

  setInitialHistoryComplete(complete);
  lastFullHistoryAuditAt = Date.now();
  console.log(
    complete
      ? "Initial data completeness verified."
      : "Initial data remains incomplete; paper trading will stay disabled until repaired.",
  );
}

function startLiveFeeds(): void {
  const liveFeeds = [
    connectBinanceWebSocket({
      symbol: SYMBOL,
      interval: "1m",
      marketType: "SPOT"
    }),

    connectBinanceWebSocket({
      symbol: SYMBOL,
      interval: "1h",
      marketType: "SPOT"
    }),

    connectBinanceWebSocket({
      symbol: SYMBOL,
      interval: "1h",
      marketType: "USD_M_FUTURES"
    })
  ];

  stopLiveFeeds = () => {
    console.log("Stopping Binance live feeds...");

    for (const feed of liveFeeds) {
      feed.close();
    }
  };
}

async function runScheduledTasks(): Promise<void> {
  const repairEndTime = new Date();
  const repairStartTime = new Date(
    repairEndTime.getTime() - LOOKBACK_HOURS * 60 * 60 * 1000,
  );

  await repairMissingCandles({
    symbol: SYMBOL,
    interval: "1m",
    marketType: "SPOT",
    startTime: repairStartTime,
    endTime: repairEndTime,
  });

  for (const marketType of ["SPOT", "USD_M_FUTURES"] as const) {
    await repairMissingCandles({
      symbol: SYMBOL,
      interval: "1h",
      marketType,
      startTime: repairStartTime,
      endTime: repairEndTime,
    });
  }

  // Retry unresolved gaps from the initial history range after each recent repair.
  if (
    !isInitialHistoryComplete() ||
    Date.now() - lastFullHistoryAuditAt >= FULL_HISTORY_AUDIT_INTERVAL
  ) {
    await verifyInitialHistory();
  }

  await processActivePaperAccountsForAllMarkets(SYMBOL);
}

async function startWorker(): Promise<void> {
  await verifyInitialHistory();

  if (isShuttingDown) {
    return;
  }

  startLiveFeeds();

  stopScheduler = startDataRepairScheduler({
    intervalMs: FIVE_MINUTES,
    task: runScheduledTasks
  });

  console.log("Trafind Worker started successfully.");

  // Run the first scheduled task immediately.
  // The scheduler will handle subsequent executions.
  await runScheduledTasks();
}

// Graceful shutdown.
async function shutdown(): Promise<void> {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  console.log("Shutting down Trafind Worker...");

  try {
    // Stop new scheduled executions and wait for the current task.
    await stopScheduler?.();

    // Stop Binance WebSocket connections.
    stopLiveFeeds?.();

    // Disconnect Prisma after background work has stopped.
    await prisma.$disconnect();

    console.log("Trafind Worker stopped.");

    process.exit(0);
  } catch (error) {
    console.error("Worker shutdown failed:", error);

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
  console.error("Worker startup failed:", error);

  stopLiveFeeds?.();

  try {
    await stopScheduler?.();
    await prisma.$disconnect();
  } finally {
    process.exit(1);
  }
});