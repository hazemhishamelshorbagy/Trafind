import {
  commitPaperCandle,
  findPaperAccountsToProcess,
  findCandlesByTimeRange,
  findLatestCandles,
} from "@trafind/database";
import { calculatePaperUnrealizedPnl } from "@trafind/database/paper-trading-metrics";
import { getStrategy } from "../backtesting/strategies/strategy-registry.js";
import type { Strategy } from "../backtesting/backtest.types.js";
import { getBinanceFundingRateAt } from "../clients/binance-funding.client.js";
import type { Candle } from "../backtesting/backtest.types.js";
import type { BinanceMarketType } from "../types/market.types.js";
import { repairMissingCandles } from "../services/data-repair.service.js";
import {
  checkPaperTradingDataReadiness,
  getHourlyReadinessWindow,
  recoverReadinessAfterRepair,
} from "../services/data-readiness.service.js";
import type { CandleReadiness } from "../services/data-readiness.service.js";

import {
  type PaperAccountState,
  processPaperCandle,
} from "./paper-trading.engine.js";

const ONE_HOUR_MS = 60 * 60 * 1000;
const inFlightPaperTradingRuns = new Set<string>();

type PaperAccountRecord = Awaited<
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
    console.error(
      `[Paper Trading] Failed to resolve strategy for account ${account.id}.`,
      error,
    );

    if (account.assetQuantity <= 0) {
      return null;
    }

    console.warn(
      `[Paper Trading] Continuing risk-only monitoring for account ${account.id}.`,
    );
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

function isAtFundingTime(time: Date): boolean {
  return (
    time.getUTCMinutes() === 0 &&
    time.getUTCSeconds() === 0 &&
    time.getUTCMilliseconds() === 0 &&
    time.getUTCHours() % 8 === 0
  );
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
      console.error(
        `[Paper Trading] Failed to process account ${entry.account.id}:`,
        error,
      );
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
    strategy: { minimumCandles: number };
  },
>(
  accounts: readonly T[],
  checkReadiness: (requiredCandles: number) => Promise<CandleReadiness>,
  processAccountTask: (entry: T) => Promise<void>,
): Promise<void> {
  const accountsByRequirement = new Map<number, T[]>();
  for (const entry of accounts) {
    const requiredCandles = entry.strategy.minimumCandles;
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
        console.warn(
          `[Paper Trading] Processing suspended for account(s) ${group
            .map(({ account }) => account.id)
            .join(", ")}: data not ready (${readiness.reason}).`,
        );
      }
    } catch (error) {
      console.error(
        `[Paper Trading] Failed candle-readiness check for account(s) ${group
          .map(({ account }) => account.id)
          .join(", ")}:`,
        error,
      );
      errors.push(error);
    }
  }

  const readyAccounts = accounts.filter(
    ({ strategy }) => readinessByRequirement.get(strategy.minimumCandles),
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

async function processAccount(
  account: PaperAccountRecord,
  strategy: Strategy,
  allowStrategyActions: boolean,
): Promise<void> {
  // 1. Get the latest available H1 candle.
  const latestRows = await findLatestCandles(
    account.symbol,
    account.interval,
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
    processingStartTime - strategy.minimumCandles * ONE_HOUR_MS;

  const rangeStartTime = new Date(warmupStartTime);

  const rangeEndTime = new Date(latest.openTime.getTime() + ONE_HOUR_MS);

  // 4. Load the complete historical range.
  const rows = await findCandlesByTimeRange(
    account.symbol,
    account.interval,
    rangeStartTime,
    rangeEndTime,
    account.marketType,
  );

  const candles = rows.map(toCandle);

  if (candles.length < strategy.minimumCandles) {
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

  // 7. Process all pending candles in chronological order.
  for (
    let candleIndex = firstUnprocessedIndex;
    candleIndex < candles.length;
    candleIndex++
  ) {
    const candle = candles[candleIndex];

    // 8. Fetch funding rate when required.
    let fundingRate: number | undefined;

    if (
      state.marketType === "USD_M_FUTURES" &&
      state.assetQuantity > 0 &&
      isAtFundingTime(candle.openTime)
    ) {
      fundingRate = await getBinanceFundingRateAt(
        account.symbol,
        candle.openTime.getTime(),
      );
    }

    // 9. Process the candle using all historical data available so far.
    const history = candles.slice(0, candleIndex + 1);

    const result = processPaperCandle(
      state,
      history,
      candle,
      strategy,
      fundingRate,
      allowStrategyActions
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
});
    // Another worker may have processed this candle,
    // or the account may have been paused.
    if (!committed) {
      return;
    }

    // 11. Update in-memory state after successful database commit.
    Object.assign(state, result.account, {
      lastProcessedOpenTime: candle.openTime,
    });
    console.info("[Paper Trading] Strategy Decision:", {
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
    ({ account, strategy, allowStrategyActions }) =>
      processAccount(account, strategy, allowStrategyActions),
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
    console.info(
      `[Paper Trading] ${symbol} ${marketType} processing is already active; deferring this trigger.`,
    );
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
