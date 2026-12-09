import { test } from "vitest";
import assert from "node:assert/strict";
import { prisma } from "@trafind/database";
import type {
  Candle,
  Strategy
} from "@trafind/trading-core";
import { processPaperCandle } from "@trafind/trading-core";
import type { PaperAccountState } from "@trafind/trading-core";
import { emaTrendPullbackStrategy } from "@trafind/trading-core";
import {
  getUnprocessedPaperCandles,
  processAccountsIndependently,
  processAccountsWithReadiness,
  processActivePaperAccounts,
  processActivePaperAccountsForAllMarkets,
  resolvePaperAccountStrategy,
  runPaperTradingIfIdle,
  validateContinuousCandles
} from "../paper-trading.service.js";
import {
  isInitialHistoryComplete,
  setInitialHistoryComplete
} from "../../services/data-readiness.service.js";

test("paper-trading catch-up across accounts and markets", async () => {
  const hourMs = 60 * 60 * 1000;
  const firstOpenTime = Date.parse("2026-11-20T08:00:00.000Z");
  
  function verifyRiskMonitoringWhenStrategyIsUnavailable(): void {
    const resolvedStrategy = resolvePaperAccountStrategy(
      {
        id: "valid-strategy-account",
        strategyName: emaTrendPullbackStrategy.name,
        assetQuantity: 0
      },
      true,
      () => emaTrendPullbackStrategy
    );
    assert.ok(resolvedStrategy);
    assert.equal(resolvedStrategy.allowStrategyActions, true);
  
    const riskOnlyStrategy = resolvePaperAccountStrategy(
      {
        id: "unavailable-strategy-account",
        strategyName: "removed strategy",
        assetQuantity: 1
      },
      true,
      () => {
        throw new Error("Strategy is not registered");
      }
    );
    assert.ok(riskOnlyStrategy);
    assert.equal(riskOnlyStrategy.allowStrategyActions, false);
    assert.equal(riskOnlyStrategy.strategy.minimumCandles, 1);
  
    const candle: Candle = {
      openTime: new Date("2026-01-02T00:00:00.000Z"),
      closeTime: new Date("2026-01-02T00:59:59.999Z"),
      open: 100,
      high: 100,
      low: 99,
      close: 100,
      volume: 1
    };
    const account: PaperAccountState = {
      id: "unavailable-strategy-account",
      marketType: "USD_M_FUTURES",
      initialCapital: 100,
      cash: 0,
      assetQuantity: 1,
      averageEntryPrice: 100,
      stopLossPrice: null,
      isolatedMargin: 100,
      realizedPnl: 0,
      equity: 100,
      lastMarkPrice: 100,
      peakEquity: 107,
      maxDrawdownLocked: false,
      dailyStartingEquity: 100,
      currentDay: "2026-01-01",
      pendingAction: null,
      pendingReason: null,
      pendingStopLoss: null,
      pendingSignalOpenTime: null,
      lastProcessedOpenTime: null,
      leverage: 1,
      feeRate: 0.001,
      slippageRate: 0.0005
    };
    const result = processPaperCandle(
      account,
      [candle],
      candle,
      riskOnlyStrategy.strategy,
      0.031,
      riskOnlyStrategy.allowStrategyActions
    );
  
    assert.deepEqual(
      result.trades.map((trade) => trade.action),
      ["FUNDING", "SELL"]
    );
    assert.equal(result.trades[1].reason, "DAILY_LOSS_LIMIT");
    assert.equal(result.account.assetQuantity, 0);
  }
  
  async function verifyReadinessIsPerAccount(): Promise<void> {
    const riskOnlyAccount = {
      account: { id: "risk-only-account", assetQuantity: 1 },
      strategy: { minimumCandles: 1 },
      allowStrategyActions: false
    };
    const strategyAccount = {
      account: { id: "strategy-account", assetQuantity: 0 },
      strategy: { minimumCandles: 5 },
      allowStrategyActions: true
    };
    const accounts = [riskOnlyAccount, strategyAccount];
    const readinessChecks: number[] = [];
    const processedAccounts: string[] = [];
    let strategyAccountReady = false;
    let strategyActions = 0;
  
    const processEligibleAccounts = () =>
      processAccountsWithReadiness(
        accounts,
        async (requiredCandles) => {
          readinessChecks.push(requiredCandles);
          return requiredCandles === 1 || strategyAccountReady
            ? { ready: true }
            : { ready: false, reason: "insufficient-history" };
        },
        async (entry) => {
          processedAccounts.push(entry.account.id);
          if (entry.allowStrategyActions) {
            strategyActions++;
          }
        }
      );
  
    await processEligibleAccounts();
    assert.deepEqual(readinessChecks, [1, 5]);
    assert.deepEqual(processedAccounts, ["risk-only-account"]);
    assert.equal(strategyActions, 0);
  
    strategyAccountReady = true;
    await processEligibleAccounts();
    assert.deepEqual(readinessChecks, [1, 5, 1, 5]);
    assert.deepEqual(processedAccounts, [
      "risk-only-account",
      "risk-only-account",
      "strategy-account"
    ]);
    assert.equal(strategyActions, 1);
  }
  
  async function verifyReadinessThroughPaperTradingService(): Promise<void> {
    type TestCandle = Candle & {
      symbol: string;
      marketType: "SPOT";
      interval: "H1";
    };
    type TestAccount = {
      id: string;
      name: string;
      symbol: string;
      marketType: "SPOT";
      interval: "H1";
      strategyName: string;
      status: "ACTIVE";
      maxDrawdownLocked: boolean;
      marginMode: null;
      initialCapital: number;
      cash: number;
      assetQuantity: number;
      averageEntryPrice: number | null;
      stopLossPrice: number | null;
      isolatedMargin: number;
      realizedPnl: number;
      equity: number;
      lastMarkPrice: number | null;
      peakEquity: number;
      dailyStartingEquity: number;
      currentDay: string;
      pendingAction: "BUY" | "SELL" | null;
      pendingReason: string | null;
      pendingStopLoss: number | null;
      pendingSignalOpenTime: Date | null;
      lastProcessedOpenTime: Date | null;
      leverage: number;
      feeRate: number;
      slippageRate: number;
      createdAt: Date;
      updatedAt: Date;
    };
    type CandleQuery = {
      where?: {
        symbol?: string;
        marketType?: string;
        interval?: string;
        openTime?: { gte?: Date; lt?: Date };
      };
      orderBy?: { openTime?: "asc" | "desc" } | { openTime?: "asc" | "desc" }[];
      take?: number;
    };
    type AccountUpdate = {
      where?: {
        id?: string;
        status?: string;
        maxDrawdownLocked?: boolean;
        lastProcessedOpenTime?: Date | null;
      };
      data?: Record<string, unknown>;
    };
  
    const hourMs = 60 * 60 * 1000;
    const currentHourOpen = Math.floor(Date.now() / hourMs) * hourMs;
    const latestClosedOpenTime = new Date(currentHourOpen - hourMs);
    const readinessNow = new Date(currentHourOpen + hourMs / 2);
    const currentDay = latestClosedOpenTime.toISOString().slice(0, 10);
    const makeCandle = (openTime: Date): TestCandle => ({
      symbol: "SOLUSDT",
      marketType: "SPOT",
      interval: "H1",
      openTime,
      closeTime: new Date(openTime.getTime() + hourMs - 1),
      open: 100,
      high: 100,
      low: 96,
      close: 96,
      volume: 1
    });
  
    const accounts: TestAccount[] = [
      {
        id: "risk-only-account",
        name: "Risk only",
        symbol: "SOLUSDT",
        marketType: "SPOT",
        interval: "H1",
        strategyName: "Unregistered strategy",
        status: "ACTIVE",
        maxDrawdownLocked: false,
        marginMode: null,
        initialCapital: 100,
        cash: 0,
        assetQuantity: 1,
        averageEntryPrice: 100,
        stopLossPrice: null,
        isolatedMargin: 0,
        realizedPnl: 0,
        equity: 100,
        lastMarkPrice: 100,
        peakEquity: 100,
        dailyStartingEquity: 100,
        currentDay,
        pendingAction: null,
        pendingReason: null,
        pendingStopLoss: null,
        pendingSignalOpenTime: null,
        lastProcessedOpenTime: null,
        leverage: 1,
        feeRate: 0.001,
        slippageRate: 0.0005,
        createdAt: readinessNow,
        updatedAt: readinessNow
      },
      {
        id: "strategy-account",
        name: "Strategy",
        symbol: "SOLUSDT",
        marketType: "SPOT",
        interval: "H1",
        strategyName: "Five candle strategy",
        status: "ACTIVE",
        maxDrawdownLocked: false,
        marginMode: null,
        initialCapital: 1000,
        cash: 1000,
        assetQuantity: 0,
        averageEntryPrice: null,
        stopLossPrice: null,
        isolatedMargin: 0,
        realizedPnl: 0,
        equity: 1000,
        lastMarkPrice: 100,
        peakEquity: 1000,
        dailyStartingEquity: 1000,
        currentDay,
        pendingAction: "BUY",
        pendingReason: "Readiness test entry",
        pendingStopLoss: 90,
        pendingSignalOpenTime: null,
        lastProcessedOpenTime: null,
        leverage: 1,
        feeRate: 0.001,
        slippageRate: 0.0005,
        createdAt: readinessNow,
        updatedAt: readinessNow
      }
    ];
    const getLastProcessedOpenTime = (accountId: string): Date | null =>
      accounts.find((account) => account.id === accountId)
        ?.lastProcessedOpenTime ?? null;
    let availableCandles = [makeCandle(latestClosedOpenTime)];
    const committedAccountIds: string[] = [];
    const committedTrades: Array<{
      accountId: string;
      action: string;
      reason: string;
    }> = [];
    let strategyAnalysisCount = 0;
    let repairCount = 0;
    const fiveCandleStrategy: Strategy = {
      name: "Five candle strategy",
      minimumCandles: 5,
      analyze: () => {
        strategyAnalysisCount++;
        return { action: "HOLD", reason: "Readiness test" };
      }
    };
  
    const paperAccountDelegate = prisma.paperAccount;
    const candleDelegate = prisma.candle;
    const paperTradeDelegate = prisma.paperTrade;
    const paperEquitySnapshotDelegate = prisma.paperEquitySnapshot;
    const originalTransaction = prisma.$transaction;
    const originalAccountFindMany = paperAccountDelegate.findMany;
    const originalAccountUpdateMany = paperAccountDelegate.updateMany;
    const originalCandleFindMany = candleDelegate.findMany;
    const originalTradeCreateMany = paperTradeDelegate.createMany;
    const originalSnapshotCreate = paperEquitySnapshotDelegate.create;
    const symbolRulesDelegate = prisma.symbolRules;
    const originalRulesFindUnique = symbolRulesDelegate.findUnique;
    const previousInitialHistoryComplete = isInitialHistoryComplete();
  
    Object.defineProperty(prisma, "$transaction", {
      configurable: true,
      value: async (
        callback: (transaction: typeof prisma) => Promise<unknown>
      ): Promise<unknown> => callback(prisma)
    });
    Object.defineProperty(paperAccountDelegate, "findMany", {
      configurable: true,
      value: async () => accounts
    });
    Object.defineProperty(paperAccountDelegate, "updateMany", {
      configurable: true,
      value: async (args: AccountUpdate) => {
        const account = accounts.find(
          (candidate) => candidate.id === args.where?.id
        );
        if (
          !account ||
          account.status !== args.where?.status ||
          account.maxDrawdownLocked !== args.where?.maxDrawdownLocked ||
          (account.lastProcessedOpenTime?.getTime() ?? null) !==
            (args.where?.lastProcessedOpenTime?.getTime() ?? null)
        ) {
          return { count: 0 };
        }
  
        Object.assign(account, args.data);
        committedAccountIds.push(account.id);
        return { count: 1 };
      }
    });
    Object.defineProperty(candleDelegate, "findMany", {
      configurable: true,
      value: async (args: CandleQuery) => {
        assert.equal(args.where?.symbol, "SOLUSDT");
        assert.equal(args.where?.marketType, "SPOT");
        assert.equal(args.where?.interval, "H1");
  
        let matchingCandles = availableCandles.filter((candle) => {
          const range = args.where?.openTime;
          return (
            (!range?.gte || candle.openTime >= range.gte) &&
            (!range?.lt || candle.openTime < range.lt)
          );
        });
        const orderBy = Array.isArray(args.orderBy)
          ? args.orderBy[0]
          : args.orderBy;
        matchingCandles = [...matchingCandles].sort(
          (left, right) => left.openTime.getTime() - right.openTime.getTime()
        );
        if (orderBy?.openTime === "desc") {
          matchingCandles.reverse();
        }
        if (args.take !== undefined) {
          matchingCandles = matchingCandles.slice(0, args.take);
        }
        return matchingCandles;
      }
    });
    Object.defineProperty(paperTradeDelegate, "createMany", {
      configurable: true,
      value: async (args: { data?: typeof committedTrades }) => {
        committedTrades.push(...(args.data ?? []));
        return { count: args.data?.length ?? 0 };
      }
    });
    Object.defineProperty(paperEquitySnapshotDelegate, "create", {
      configurable: true,
      value: async () => ({})
    });
  
    Object.defineProperty(symbolRulesDelegate, "findUnique", {
      configurable: true,
      value: async () => ({
        tickSize: "0.01",
        stepSize: "0.1",
        minQuantity: "0.1",
        maxQuantity: "90000",
        minNotional: "5"
      })
    });

    setInitialHistoryComplete(true);
    try {
      const serviceOverrides = {
        strategyResolver: (strategyName: string) => {
          if (strategyName === fiveCandleStrategy.name) {
            return fiveCandleStrategy;
          }
          throw new Error(`Unknown strategy: ${strategyName}`);
        },
        repairMissingCandles: async () => {
          repairCount++;
          return { repaired: 0, remaining: 1 };
        },
        now: () => readinessNow
      };
  
      await processActivePaperAccounts(
        "SOLUSDT",
        "SPOT",
        serviceOverrides
      );
  
      assert.deepEqual(committedAccountIds, ["risk-only-account"]);
      assert.equal(accounts[0].assetQuantity, 0);
      assert.equal(
        getLastProcessedOpenTime("risk-only-account")?.getTime(),
        latestClosedOpenTime.getTime()
      );
      assert.equal(accounts[1].assetQuantity, 0);
      assert.equal(accounts[1].pendingAction, "BUY");
      assert.equal(getLastProcessedOpenTime("strategy-account"), null);
      assert.equal(strategyAnalysisCount, 0);
      assert.equal(repairCount, 1);
      assert.deepEqual(committedTrades.map(({ accountId, reason }) => ({
        accountId,
        reason
      })), [{
        accountId: "risk-only-account",
        reason: "DAILY_LOSS_LIMIT"
      }]);
  
      availableCandles = Array.from({ length: 5 }, (_, index) =>
        makeCandle(
          new Date(latestClosedOpenTime.getTime() - (4 - index) * hourMs)
        )
      );
  
      await processActivePaperAccounts(
        "SOLUSDT",
        "SPOT",
        serviceOverrides
      );
  
      assert.deepEqual(committedAccountIds, [
        "risk-only-account",
        "strategy-account"
      ]);
      assert.equal(strategyAnalysisCount, 1);
      assert.equal(accounts[1].assetQuantity > 0, true);
      // The service must pass the stored rules to the engine: one decimal only.
      assert.equal(
        accounts[1].assetQuantity,
        Number(accounts[1].assetQuantity.toFixed(1))
      );
      assert.equal(
        getLastProcessedOpenTime("strategy-account")?.getTime(),
        latestClosedOpenTime.getTime()
      );
      assert.ok(
        committedTrades.some(
          (trade) =>
            trade.accountId === "strategy-account" && trade.action === "BUY"
        )
      );
    } finally {
      Object.defineProperty(prisma, "$transaction", {
        configurable: true,
        value: originalTransaction
      });
      Object.defineProperty(paperAccountDelegate, "findMany", {
        configurable: true,
        value: originalAccountFindMany
      });
      Object.defineProperty(paperAccountDelegate, "updateMany", {
        configurable: true,
        value: originalAccountUpdateMany
      });
      Object.defineProperty(candleDelegate, "findMany", {
        configurable: true,
        value: originalCandleFindMany
      });
      Object.defineProperty(paperTradeDelegate, "createMany", {
        configurable: true,
        value: originalTradeCreateMany
      });
      Object.defineProperty(paperEquitySnapshotDelegate, "create", {
        configurable: true,
        value: originalSnapshotCreate
      });
      Object.defineProperty(symbolRulesDelegate, "findUnique", {
        configurable: true,
        value: originalRulesFindUnique
      });
      setInitialHistoryComplete(previousInitialHistoryComplete);
    }
  }
  
  function createCandles(count: number): Candle[] {
    return Array.from({ length: count }, (_, index) => {
      const openTime = new Date(firstOpenTime + index * hourMs);
      return {
        openTime,
        closeTime: new Date(openTime.getTime() + hourMs - 1),
        open: 100 + index,
        high: 102 + index,
        low: 99 + index,
        close: 101 + index,
        volume: 1
      };
    });
  }
  
  const candles = createCandles(3);
  const missedCandles = getUnprocessedPaperCandles(
    candles,
    candles[0].openTime,
    "paper-test"
  );
  assert.deepEqual(
    missedCandles.map((candle) => candle.openTime),
    [candles[1].openTime, candles[2].openTime]
  );
  assert.deepEqual(
    getUnprocessedPaperCandles(candles, candles[2].openTime, "paper-test"),
    []
  );
  assert.deepEqual(
    getUnprocessedPaperCandles(candles, null, "new-paper-test"),
    [candles[2]]
  );
  assert.throws(
    () =>
      getUnprocessedPaperCandles(
        [candles[0], candles[2]],
        candles[0].openTime,
        "paper-test"
      ),
    /unrepaired H1 gap/
  );
  assert.throws(
    () =>
      validateContinuousCandles(
        [candles[0], candles[2]],
        "risk-only-account"
      ),
    /missing H1 candle/
  );
  
  function verifyRiskBreachDuringHistoricalReplay(): void {
    const replayCandles = createCandles(3);
    replayCandles[2] = {
      ...replayCandles[2],
      low: 96
    };
    const replay = getUnprocessedPaperCandles(
      replayCandles,
      replayCandles[0].openTime,
      "replayed-risk-account"
    );
    const history: Candle[] = replayCandles.slice(0, 1);
    let state: PaperAccountState = {
      id: "replayed-risk-account",
      marketType: "SPOT",
      initialCapital: 3000,
      cash: 0,
      assetQuantity: 30,
      averageEntryPrice: 100,
      stopLossPrice: null,
      isolatedMargin: 0,
      realizedPnl: 0,
      equity: 3000,
      lastMarkPrice: 100,
      peakEquity: 3050,
      maxDrawdownLocked: false,
      dailyStartingEquity: 3000,
      currentDay: replayCandles[0].openTime.toISOString().slice(0, 10),
      pendingAction: null,
      pendingReason: null,
      pendingStopLoss: null,
      pendingSignalOpenTime: null,
      lastProcessedOpenTime: replayCandles[0].openTime,
      leverage: 1,
      feeRate: 0.001,
      slippageRate: 0.0005
    };
    const replayStrategy: Strategy = {
      ...emaTrendPullbackStrategy,
      minimumCandles: 1,
      analyze: () => ({ action: "HOLD", reason: "replay test" })
    };
    const recordedRiskExits: string[] = [];
  
    for (const replayCandle of replay) {
      history.push(replayCandle);
      const result = processPaperCandle(
        state,
        history,
        replayCandle,
        replayStrategy
      );
      recordedRiskExits.push(
        ...result.trades
          .filter((trade) => trade.reason === "DAILY_LOSS_LIMIT")
          .map((trade) => trade.reason)
      );
      state = { ...result.account, id: state.id };
    }
  
    assert.deepEqual(recordedRiskExits, ["DAILY_LOSS_LIMIT"]);
    assert.equal(state.assetQuantity, 0);
  }
  
  async function verifyBothMarketsCatchUpSequentially(): Promise<void> {
    const processedMarkets: string[] = [];
    const replayedCandles = new Map<string, Date[]>();
    let concurrentCalls = 0;
    let maximumConcurrentCalls = 0;
  
    await processActivePaperAccountsForAllMarkets(
      "SOLUSDT",
      async (_symbol, marketType) => {
        concurrentCalls++;
        maximumConcurrentCalls = Math.max(
          maximumConcurrentCalls,
          concurrentCalls
        );
        processedMarkets.push(marketType);
        replayedCandles.set(
          marketType,
          getUnprocessedPaperCandles(
            candles,
            candles[0].openTime,
            `${marketType}-paper-test`
          ).map((candle) => candle.openTime)
        );
        await Promise.resolve();
        concurrentCalls--;
      }
    );
  
    assert.deepEqual(processedMarkets, ["SPOT", "USD_M_FUTURES"]);
    assert.equal(maximumConcurrentCalls, 1);
    assert.deepEqual(replayedCandles.get("SPOT"), [
      candles[1].openTime,
      candles[2].openTime
    ]);
    assert.deepEqual(replayedCandles.get("USD_M_FUTURES"), [
      candles[1].openTime,
      candles[2].openTime
    ]);
  }
  
  async function verifyAccountFailuresReportedAfterAllAccounts(): Promise<void> {
    const attemptedAccounts: string[] = [];
    const accountFailure = new Error("Simulated account processing failure");
  
    await assert.rejects(
      processAccountsIndependently(
        [
          { account: { id: "failed-account" } },
          { account: { id: "healthy-account" } }
        ],
        async ({ account }) => {
          attemptedAccounts.push(account.id);
          if (account.id === "failed-account") {
            throw accountFailure;
          }
        }
      ),
      (error: unknown) => {
        assert.ok(error instanceof AggregateError);
        assert.deepEqual(error.errors, [accountFailure]);
        return true;
      }
    );
  
    assert.deepEqual(attemptedAccounts, ["failed-account", "healthy-account"]);
  }
  
  async function verifyMarketFailureDoesNotSkipOtherMarket(): Promise<void> {
    const attemptedMarkets: string[] = [];
    const attemptedAccounts: string[] = [];
  
    await assert.rejects(
      processActivePaperAccountsForAllMarkets(
        "SOLUSDT",
        async (_symbol, marketType) => {
          attemptedMarkets.push(marketType);
          if (marketType === "SPOT") {
            await processAccountsIndependently(
              [
                { account: { id: "spot-failed-account" } },
                { account: { id: "spot-healthy-account" } }
              ],
              async ({ account }) => {
                attemptedAccounts.push(account.id);
                if (account.id === "spot-failed-account") {
                  throw new Error("Simulated Spot account processing failure");
                }
              }
            );
          }
        }
      ),
      (error: unknown) => {
        assert.ok(error instanceof AggregateError);
        assert.match(error.message, /Failed to process 1 paper account/);
        return true;
      }
    );
  
    assert.deepEqual(attemptedMarkets, ["SPOT", "USD_M_FUTURES"]);
    assert.deepEqual(attemptedAccounts, [
      "spot-failed-account",
      "spot-healthy-account"
    ]);
  }
  
  async function verifyPerMarketConcurrencyGuard(): Promise<void> {
    let releaseSpotRun: () => void = () => {};
    const spotRunGate = new Promise<void>((resolve) => {
      releaseSpotRun = resolve;
    });
    let spotRunCount = 0;
    let futuresRunCount = 0;
  
    const firstSpotRun = runPaperTradingIfIdle(
      "SOLUSDT",
      "SPOT",
      async () => {
        spotRunCount++;
        await spotRunGate;
      }
    );
  
    const duplicateSpotRun = await runPaperTradingIfIdle(
      "SOLUSDT",
      "SPOT",
      async () => {
        spotRunCount++;
      }
    );
    const futuresRun = await runPaperTradingIfIdle(
      "SOLUSDT",
      "USD_M_FUTURES",
      async () => {
        futuresRunCount++;
      }
    );
  
    assert.equal(duplicateSpotRun, false);
    assert.equal(futuresRun, true);
    assert.equal(spotRunCount, 1);
    assert.equal(futuresRunCount, 1);
  
    releaseSpotRun();
    assert.equal(await firstSpotRun, true);
    assert.equal(
      await runPaperTradingIfIdle("SOLUSDT", "SPOT", async () => {
        spotRunCount++;
      }),
      true
    );
    assert.equal(spotRunCount, 2);
  }
  
  verifyRiskMonitoringWhenStrategyIsUnavailable();
  await verifyReadinessIsPerAccount();
  await verifyReadinessThroughPaperTradingService();
  verifyRiskBreachDuringHistoricalReplay();
  await verifyBothMarketsCatchUpSequentially();
  await verifyAccountFailuresReportedAfterAllAccounts();
  await verifyMarketFailureDoesNotSkipOtherMarket();
  await verifyPerMarketConcurrencyGuard();
  
  console.log("Paper trading market catch-up tests passed.");
});
