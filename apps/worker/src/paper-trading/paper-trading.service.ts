import {
  commitPaperCandle,
  findClosedPositionProfit,
  findPaperAccountsToProcess,
  findCandlesByTimeRange,
  findLatestCandles,
  findSymbolRules,
} from "@trafind/database";
import {
  aggregateCandles,
  calculatePaperUnrealizedPnl,
  fromStoredInterval,
  getRequiredHourlyCandles,
  selectStrategyStep,
  type CandleIntervalName,
} from "@trafind/trading-core";
import { alerter, log } from "../observability/index.js";
import { buildPaperAlerts, findClosingTrade } from "./paper-trading-alerts.js";
import { getStrategy } from "@trafind/trading-core";
import type { Strategy } from "@trafind/trading-core";
import { getBinanceFundingRates } from "../clients/binance-funding.client.js";
import type { Candle } from "@trafind/trading-core";
import type { BinanceMarketType } from "../types/market.types.js";
import { repairMissingCandles } from "../services/data-repair.service.js";
import {
  checkPaperTradingDataReadiness,
  getHourlyReadinessWindow,
  recoverReadinessAfterRepair,
} from "../services/data-readiness.service.js";
import type { CandleReadiness } from "../services/data-readiness.service.js";

import {
  DEFAULT_PAPER_RISK_CONFIG,
  type PaperRiskConfig,
  type PaperAccountState,
  type PaperTradeDraft,
  processPaperCandle,
} from "@trafind/trading-core";

const ONE_HOUR_MS = 60 * 60 * 1000;
const inFlightPaperTradingRuns = new Set<string>();

export type PaperAccountRecord = Awaited<
  ReturnType<typeof findPaperAccountsToProcess>
>[number];

type CandleRecord = Awaited<ReturnType<typeof findCandlesByTimeRange>>[number];

type PaperTradingServiceOverrides = {
  strategyResolver?: typeof getStrategy;
  repairMissingCandles?: typeof repairMissingCandles;
  now?: () => Date;
};

const riskOnlyStrategy: Strategy = {
  name: "Risk-only monitoring",
  minimumCandles: 1,
  analyze: () => ({ action: "HOLD", reason: "Risk-only monitoring" }),
};

export function resolvePaperAccountStrategy(
  account: {
    id: string;
    strategyName: string;
    assetQuantity: number;
  },
  allowStrategyActions: boolean,
  strategyResolver: typeof getStrategy = getStrategy,
): { strategy: Strategy; allowStrategyActions: boolean } | null {
  try {
    return {
      strategy: strategyResolver(account.strategyName),
      allowStrategyActions,
    };
  } catch (error) {
    log.error("Paper strategy could not be resolved", { accountId: account.id, error });

    if (account.assetQuantity === 0) {
      return null;
    }

    log.warn("Continuing risk-only monitoring", { accountId: account.id });
    return {
      strategy: riskOnlyStrategy,
      allowStrategyActions: false,
    };
  }
}

function toState(account: PaperAccountRecord): PaperAccountState {
  return {
    id: account.id,
    marketType: account.marketType,
    initialCapital: Number(account.initialCapital),
    cash: Number(account.cash),
    assetQuantity: Number(account.assetQuantity),

    averageEntryPrice:
      account.averageEntryPrice === null
        ? null
        : Number(account.averageEntryPrice),

    stopLossPrice:
      account.stopLossPrice === null ? null : Number(account.stopLossPrice),

    isolatedMargin: Number(account.isolatedMargin),
    realizedPnl: Number(account.realizedPnl),
    equity: Number(account.equity),

    lastMarkPrice:
      account.lastMarkPrice === null ? null : Number(account.lastMarkPrice),

    peakEquity: Number(account.peakEquity),
    maxDrawdownLocked: account.maxDrawdownLocked,
    dailyStartingEquity: Number(account.dailyStartingEquity),
    currentDay: account.currentDay,

    pendingAction: account.pendingAction,
    pendingReason: account.pendingReason,

    pendingStopLoss:
      account.pendingStopLoss === null ? null : Number(account.pendingStopLoss),

    pendingSignalOpenTime: account.pendingSignalOpenTime,
    lastProcessedOpenTime: account.lastProcessedOpenTime,

    leverage: account.leverage,
    feeRate: Number(account.feeRate),
    slippageRate: Number(account.slippageRate),
  };
}

function toCandle(candle: CandleRecord): Candle {
  return {
    openTime: candle.openTime,
    closeTime: candle.closeTime,
    open: Number(candle.open),
    high: Number(candle.high),
    low: Number(candle.low),
    close: Number(candle.close),
    volume: Number(candle.volume),
  };
}

export function validateContinuousCandles(
  candles: Candle[],
  accountId: string,
): void {
  for (let index = 1; index < candles.length; index++) {
    const previousTime = candles[index - 1].openTime.getTime();
    const currentTime = candles[index].openTime.getTime();

    if (currentTime - previousTime !== ONE_HOUR_MS) {
      throw new Error(`Paper account ${accountId} has a missing H1 candle`);
    }
  }
}

export function getUnprocessedPaperCandles(
  candles: Candle[],
  lastProcessedOpenTime: Date | null,
  accountId: string,
): Candle[] {
  if (lastProcessedOpenTime === null) {
    return candles.slice(-1);
  }

  const firstUnprocessedIndex = candles.findIndex(
    (candle) => candle.openTime.getTime() > lastProcessedOpenTime.getTime(),
  );

  if (firstUnprocessedIndex < 0) {
    return [];
  }

  const unprocessedCandles = candles.slice(firstUnprocessedIndex);
  let previousOpenTime = lastProcessedOpenTime.getTime();

  for (const candle of unprocessedCandles) {
    const currentOpenTime = candle.openTime.getTime();

    if (currentOpenTime - previousOpenTime !== ONE_HOUR_MS) {
      throw new Error(`Paper account ${accountId} has an unrepaired H1 gap`);
    }

    previousOpenTime = currentOpenTime;
  }

  return unprocessedCandles;
}

export async function runPaperTradingIfIdle(
  symbol: string,
  marketType: BinanceMarketType,
  task: () => Promise<void>,
): Promise<boolean> {
  const key = `${symbol}:${marketType}`;
  if (inFlightPaperTradingRuns.has(key)) {
    return false;
  }

  inFlightPaperTradingRuns.add(key);
  try {
    await task();
    return true;
  } finally {
    inFlightPaperTradingRuns.delete(key);
  }
}

export async function processAccountsIndependently<
  T extends { account: { id: string } },
>(
  accounts: readonly T[],
  processAccountTask: (entry: T) => Promise<void>,
): Promise<void> {
  const errors: unknown[] = [];

  for (const entry of accounts) {
    try {
      await processAccountTask(entry);
    } catch (error) {
      log.error("Paper account processing failed", { accountId: entry.account.id, error });
      errors.push(error);
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(
      errors,
      `Failed to process ${errors.length} paper account(s).`,
    );
  }
}

export async function processAccountsWithReadiness<
  T extends {
    account: { id: string };
    strategy: Pick<Strategy, "minimumCandles" | "lookbackCandles">;
    /** Candles the strategy decides on; hourly when omitted. */
    interval?: CandleIntervalName;
  },
>(
  accounts: readonly T[],
  checkReadiness: (requiredCandles: number) => Promise<CandleReadiness>,
  processAccountTask: (entry: T) => Promise<void>,
): Promise<void> {
  const requirement = ({ strategy, interval = "1h" }: T) =>
    getRequiredHourlyCandles(strategy, interval);
  const accountsByRequirement = new Map<number, T[]>();
  for (const entry of accounts) {
    const requiredCandles = requirement(entry);
    const group = accountsByRequirement.get(requiredCandles) ?? [];
    group.push(entry);
    accountsByRequirement.set(requiredCandles, group);
  }

  const readinessByRequirement = new Map<number, boolean>();
  const errors: unknown[] = [];

  for (const [requiredCandles, group] of accountsByRequirement) {
    try {
      const readiness = await checkReadiness(requiredCandles);
      readinessByRequirement.set(requiredCandles, readiness.ready);
      if (!readiness.ready) {
        log.warn("Paper processing suspended: data not ready", {
          accountIds: group.map(({ account }) => account.id),
          reason: readiness.reason,
        });
      }
    } catch (error) {
      log.error("Paper candle-readiness check failed", {
        accountIds: group.map(({ account }) => account.id),
        error,
      });
      errors.push(error);
    }
  }

  const readyAccounts = accounts.filter((entry) =>
    readinessByRequirement.get(requirement(entry)),
  );
  try {
    await processAccountsIndependently(readyAccounts, processAccountTask);
  } catch (error) {
    if (error instanceof AggregateError) {
      errors.push(...error.errors);
    } else {
      errors.push(error);
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(
      errors,
      `Failed to process ${errors.length} paper account task(s).`,
    );
  }
}

/** For the alert only, so a failed lookup must never stop an account. */
async function findAlertProfit(
  accountId: string,
  quantityBefore: number,
  trades: readonly PaperTradeDraft[],
): Promise<number | null> {
  const closingTrade = findClosingTrade(quantityBefore, trades);
  if (!alerter.enabled || !closingTrade || closingTrade.action === "FUNDING") {
    return null;
  }
  try {
    return await findClosedPositionProfit(accountId, closingTrade.action, closingTrade.candleOpenTime);
  } catch (error) {
    log.warn("Profit for the trade alert could not be read", { accountId, error });
    return null;
  }
}

/**
 * Processes an account's unprocessed hourly candles in order and commits each one. Portfolios
 * call it too, with their own strategy and risk settings, so every account shares one path.
 */
export async function processAccount(
  account: PaperAccountRecord,
  strategy: Strategy,
  interval: CandleIntervalName,
  allowStrategyActions: boolean,
  risk: Readonly<PaperRiskConfig> = DEFAULT_PAPER_RISK_CONFIG,
): Promise<void> {
  const requiredCandles = getRequiredHourlyCandles(strategy, interval);

  // 1. Get the latest H1 candle. Every account trades on these, whatever its
  // strategy decides on, so stops and funding are checked each hour.
  const latestRows = await findLatestCandles(
    account.symbol,
    "H1",
    1,
    account.marketType,
  );

  const latest = latestRows[0];

  if (!latest) {
    return;
  }

  // 2. Determine the first candle that needs processing.
  const processingStartTime = account.lastProcessedOpenTime
    ? account.lastProcessedOpenTime.getTime() + ONE_HOUR_MS
    : latest.openTime.getTime();

  // 3. Load enough historical candles before that point for indicators.
  const warmupStartTime =
    processingStartTime - requiredCandles * ONE_HOUR_MS;

  const rangeStartTime = new Date(warmupStartTime);

  const rangeEndTime = new Date(latest.openTime.getTime() + ONE_HOUR_MS);

  // 4. Load the complete historical range.
  const rows = await findCandlesByTimeRange(
    account.symbol,
    "H1",
    rangeStartTime,
    rangeEndTime,
    account.marketType,
  );

  const candles = rows.map(toCandle);
  const signalCandles = interval === "1h" ? candles : aggregateCandles(candles, interval);

  if (signalCandles.length < strategy.minimumCandles) {
    return;
  }

  // 5. Validate candle continuity.
  validateContinuousCandles(candles, account.id);

  // 6. Convert the database account into engine state.
  const state = toState(account);
  const unprocessedCandles = getUnprocessedPaperCandles(
    candles,
    state.lastProcessedOpenTime,
    account.id,
  );
  const firstUnprocessedIndex = candles.length - unprocessedCandles.length;

  const symbolRules = await findSymbolRules(account.symbol, account.marketType);
  if (!symbolRules) {
    log.warn("No order rules stored; paper entries are not rounded", {
      symbol: account.symbol,
      marketType: account.marketType,
    });
  }

  if (firstUnprocessedIndex + 1 < requiredCandles) {
    log.warn("Paper strategy has less history than its backtest would use", {
      accountId: account.id,
      available: firstUnprocessedIndex + 1,
      expected: requiredCandles,
    });
  }

  const signalIndexByCloseTime = new Map(
    signalCandles.map(({ closeTime }, index) => [closeTime.getTime(), index]),
  );
  let fundingRates: Map<number, number> | undefined;

  // 7. Process all pending candles in chronological order.
  for (
    let candleIndex = firstUnprocessedIndex;
    candleIndex < candles.length;
    candleIndex++
  ) {
    const candle = candles[candleIndex];

    // 8. Look up the funding event at this open, if one happened.
    // Loaded once per run, and only when a Futures position is held.
    let fundingRate: number | undefined;

    if (
      state.marketType === "USD_M_FUTURES" &&
      state.assetQuantity !== 0
    ) {
      fundingRates ??= await getBinanceFundingRates(
        account.symbol,
        candle.openTime,
        latest.openTime,
      );
      fundingRate = fundingRates.get(candle.openTime.getTime());
    }

    // 9. Process the candle with the same history window a backtest uses.
    const step = selectStrategyStep(
      strategy,
      signalCandles,
      signalIndexByCloseTime.get(candle.closeTime.getTime()),
    );

    const result = processPaperCandle(
      state,
      step.history,
      candle,
      step.strategy,
      fundingRate,
      allowStrategyActions,
      risk,
      symbolRules,
    );

    // 10. Save account state and trades atomically.
   const finalAccount = result.account;

const markPrice = finalAccount.lastMarkPrice ?? candle.close;

const unrealizedPnl = calculatePaperUnrealizedPnl(
  finalAccount.assetQuantity,
  finalAccount.averageEntryPrice,
  markPrice,
) ?? 0;

const committed = await commitPaperCandle({
  accountId: account.id,
  expectedStatus: account.status,
  expectedLastProcessedOpenTime: state.lastProcessedOpenTime,
  expectedMaxDrawdownLocked: state.maxDrawdownLocked,
  candleOpenTime: candle.openTime,
  accountUpdate: result.account,
  trades: result.trades,
  equitySnapshot: {
    accountId: account.id,
    candleOpenTime: candle.openTime,
    cash: finalAccount.cash,
    assetQuantity: finalAccount.assetQuantity,
    markPrice,
    equity: finalAccount.equity,
    realizedPnl: finalAccount.realizedPnl,
    unrealizedPnl,
  },
  skippedOrder: result.skippedOrder && {
    accountId: account.id,
    candleOpenTime: candle.openTime,
    action: result.skippedOrder.action,
    // Strategy orders are off when the account or its portfolio is paused, or the strategy is missing.
    code: result.skippedOrder.code !== "ACTIONS_OFF"
      ? result.skippedOrder.code
      : strategy === riskOnlyStrategy ? "NO_STRATEGY" : "PAUSED",
    signalReason: result.skippedOrder.signalReason?.slice(0, 200) ?? null,
    signalOpenTime: result.skippedOrder.signalOpenTime,
  },
});
    // Another worker may have processed this candle,
    // or the account may have been paused.
    if (!committed) {
      return;
    }

    // 11. Update in-memory state after successful database commit.
    const wasMaxDrawdownLocked = state.maxDrawdownLocked;
    const quantityBefore = state.assetQuantity;
    Object.assign(state, result.account, {
      lastProcessedOpenTime: candle.openTime,
    });

    // 12. Alert on opened and closed positions and new drawdown locks.
    for (const alert of buildPaperAlerts({
      accountId: account.id,
      accountName: account.name,
      symbol: account.symbol,
      marketType: account.marketType,
      candleOpenTime: candle.openTime,
      wasMaxDrawdownLocked,
      isMaxDrawdownLocked: result.account.maxDrawdownLocked,
      equity: result.account.equity,
      quantityBefore,
      stopLossPrice: result.account.stopLossPrice,
      positionProfit: await findAlertProfit(account.id, quantityBefore, result.trades),
      trades: result.trades,
    })) {
      await alerter.send(alert);
    }

    if (result.rejectedEntry) {
      log.warn("Paper entry skipped: order too small for Binance", {
        accountId: account.id,
        symbol: account.symbol,
        marketType: account.marketType,
        candleOpenTime: candle.openTime.toISOString(),
        rejection: result.rejectedEntry,
        rules: symbolRules,
      });
    }

    log.info("Paper strategy decision", {
      accountId: account.id,
      accountName: account.name,
      symbol: account.symbol,
      candleOpenTime: candle.openTime.toISOString(),
      action: result.decision.action,
      reason: result.decision.reason,
      stopLoss: result.decision.stopLoss,
      executionStatus:
        result.trades.length > 0
          ? "EXECUTED"
          : result.decision.action === "HOLD"
            ? "NO_ACTION"
            : "PENDING",
    });
  }
}

async function processActivePaperAccountsUnlocked(
  symbol: string,
  marketType: BinanceMarketType,
  overrides: PaperTradingServiceOverrides,
): Promise<void> {
  const accounts = await findPaperAccountsToProcess(marketType, symbol);
  if (accounts.length === 0) {
    return;
  }

  const accountsToProcess: Array<{
    account: PaperAccountRecord;
    strategy: Strategy;
    interval: CandleIntervalName;
    allowStrategyActions: boolean;
  }> = [];
  for (const account of accounts) {
    const strategyResolution = resolvePaperAccountStrategy(
      {
        id: account.id,
        strategyName: account.strategyName,
        assetQuantity: Number(account.assetQuantity),
      },
      account.status === "ACTIVE",
      overrides.strategyResolver,
    );
    if (strategyResolution) {
      accountsToProcess.push({
        account,
        ...strategyResolution,
        // Risk checks alone need no longer candles.
        interval:
          strategyResolution.strategy === riskOnlyStrategy
            ? "1h"
            : fromStoredInterval(account.interval),
      });
    }
  }

  if (accountsToProcess.length === 0) {
    return;
  }

  const now = overrides.now?.() ?? new Date();
  await processAccountsWithReadiness(
    accountsToProcess,
    async (requiredCandles) => {
      const readinessWindow = getHourlyReadinessWindow(now, requiredCandles);
      const readiness = await checkPaperTradingDataReadiness(
        symbol,
        marketType,
        requiredCandles,
        now,
      );

      return recoverReadinessAfterRepair(
        readiness,
        () =>
          (overrides.repairMissingCandles ?? repairMissingCandles)({
            symbol,
            interval: "1h",
            marketType,
            startTime: readinessWindow.startTime,
            endTime: readinessWindow.endTime,
          }),
        () =>
          checkPaperTradingDataReadiness(
            symbol,
            marketType,
            requiredCandles,
          ),
      );
    },
    ({ account, strategy, interval, allowStrategyActions }) =>
      processAccount(account, strategy, interval, allowStrategyActions),
  );
}

export async function processActivePaperAccounts(
  symbol: string,
  marketType: BinanceMarketType,
  overrides: PaperTradingServiceOverrides = {},
): Promise<void> {
  const started = await runPaperTradingIfIdle(
    symbol,
    marketType,
    () => processActivePaperAccountsUnlocked(symbol, marketType, overrides),
  );
  if (!started) {
    log.info("Paper processing already active; deferring trigger", { symbol, marketType });
  }
}

export async function processActivePaperAccountsForAllMarkets(
  symbol: string,
  processAccounts: typeof processActivePaperAccounts =
    processActivePaperAccounts,
): Promise<void> {
  const errors: unknown[] = [];

  for (const marketType of ["SPOT", "USD_M_FUTURES"] as const) {
    try {
      await processAccounts(symbol, marketType);
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length === 1) {
    throw errors[0];
  }

  if (errors.length > 1) {
    throw new AggregateError(
      errors,
      `Paper trading catch-up failed for ${symbol} in multiple markets.`,
    );
  }
}
