import { test } from "vitest";

import assert from "node:assert/strict";

import type { Candle } from "../src/backtesting/backtest.types.js";
import {
  PaperAccountState,
  processPaperCandle
} from "../src/paper/paper-trading.engine.js";
import { emaTrendPullbackStrategy } from "../src/strategies/ema-trend-pullback.strategy.js";

test("paper-trading engine fills, risk limits, futures margin and funding", async () => {
  function createAccount(
    overrides: Partial<PaperAccountState> = {}
  ): PaperAccountState {
    return {
      id: "paper-test",
      marketType: "SPOT",
      initialCapital: 1000,
      cash: 1000,
      assetQuantity: 0,
      averageEntryPrice: null,
      stopLossPrice: null,
      isolatedMargin: 0,
      realizedPnl: 0,
      equity: 1000,
      lastMarkPrice: null,
      peakEquity: 1000,
      maxDrawdownLocked: false,
      dailyStartingEquity: 1000,
      currentDay: "2026-01-01",
      pendingAction: null,
      pendingReason: null,
      pendingStopLoss: null,
      pendingSignalOpenTime: null,
      lastProcessedOpenTime: null,
      leverage: 1,
      feeRate: 0.001,
      slippageRate: 0.0005,
      ...overrides
    };
  }

  function candle(
    openTime: string,
    open: number,
    low: number,
    close: number
  ): Candle {
    return {
      openTime: new Date(openTime),
      closeTime: new Date(new Date(openTime).getTime() + 3_599_999),
      open,
      high: Math.max(open, close),
      low,
      close,
      volume: 1
    };
  }

  const entryCandle = candle("2026-01-01T01:00:00.000Z", 100, 95, 101);

  const spotEntry = processPaperCandle(
    createAccount({
      pendingAction: "BUY",
      pendingReason: "test entry",
      pendingStopLoss: 90
    }),
    [],
    entryCandle,
    emaTrendPullbackStrategy
  );

  assert.equal(spotEntry.trades.length, 1);
  assert.equal(spotEntry.trades[0].action, "BUY");
  assert.ok(spotEntry.account.cash < 1000);
  assert.ok(spotEntry.account.assetQuantity > 0);

  function processHeldPosition(
    overrides: Partial<PaperAccountState>,
    candleValue: Candle
  ) {
    return processPaperCandle(
      createAccount({
        cash: 0,
        assetQuantity: 30,
        averageEntryPrice: 100,
        equity: 3000,
        peakEquity: 3050,
        dailyStartingEquity: 3000,
        ...overrides
      }),
      [],
      candleValue,
      emaTrendPullbackStrategy
    );
  }

  const dailyLossAtThreshold = processHeldPosition(
    {},
    candle("2026-01-01T02:00:00.000Z", 100, 97, 99)
  );
  assert.equal(dailyLossAtThreshold.trades.length, 1);
  assert.equal(dailyLossAtThreshold.trades[0].reason, "DAILY_LOSS_LIMIT");
  assert.equal(dailyLossAtThreshold.trades[0].executionPrice, 97 * 0.9995);
  assert.equal(dailyLossAtThreshold.account.assetQuantity, 0);

  const dailyLossGap = processHeldPosition(
    {},
    candle("2026-01-01T02:00:00.000Z", 96, 95, 96)
  );
  assert.equal(dailyLossGap.trades[0].reason, "DAILY_LOSS_LIMIT");
  assert.equal(dailyLossGap.trades[0].executionPrice, 96 * 0.9995);

  const dailyLossBelowLimit = processHeldPosition(
    {},
    candle("2026-01-01T02:00:00.000Z", 100, 97.1, 99)
  );
  assert.equal(dailyLossBelowLimit.account.assetQuantity, 30);
  assert.equal(dailyLossBelowLimit.trades.length, 0);

  const dailyLossAboveLimit = processHeldPosition(
    {},
    candle("2026-01-01T02:00:00.000Z", 100, 96.9, 99)
  );
  assert.equal(dailyLossAboveLimit.trades[0].reason, "DAILY_LOSS_LIMIT");

  const drawdownAtThreshold = processHeldPosition(
    {
      dailyStartingEquity: 2500,
      peakEquity: 3000,
      equity: 3000
    },
    candle("2026-01-01T02:00:00.000Z", 100, 90, 95)
  );
  assert.equal(drawdownAtThreshold.trades[0].reason, "MAX_DRAWDOWN_LIMIT");
  assert.equal(drawdownAtThreshold.account.assetQuantity, 0);
  assert.equal(drawdownAtThreshold.account.maxDrawdownLocked, true);

  const simultaneousRiskLimits = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 9.7,
      averageEntryPrice: 100,
      equity: 970,
      peakEquity: 970,
      dailyStartingEquity: 900
    }),
    [],
    candle("2026-01-01T02:00:00.000Z", 100, 90, 95),
    emaTrendPullbackStrategy
  );
  assert.equal(
    simultaneousRiskLimits.trades[0].reason,
    "MAX_DRAWDOWN_LIMIT"
  );
  assert.equal(simultaneousRiskLimits.account.maxDrawdownLocked, true);

  const drawdownBelowLimit = processHeldPosition(
    {
      dailyStartingEquity: 2500,
      peakEquity: 3000,
      equity: 3000
    },
    candle("2026-01-01T02:00:00.000Z", 100, 90.1, 95)
  );
  assert.equal(drawdownBelowLimit.account.assetQuantity, 30);
  assert.equal(drawdownBelowLimit.account.maxDrawdownLocked, false);

  const drawdownGap = processHeldPosition(
    {
      dailyStartingEquity: 2500,
      peakEquity: 3000,
      equity: 3000
    },
    candle("2026-01-01T02:00:00.000Z", 89, 88, 89)
  );
  assert.equal(drawdownGap.trades[0].reason, "MAX_DRAWDOWN_LIMIT");
  assert.equal(drawdownGap.trades[0].executionPrice, 89 * 0.9995);
  assert.equal(drawdownGap.account.maxDrawdownLocked, true);

  const intrabarNewPeakDrawdown = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 30,
      averageEntryPrice: 100,
      equity: 3000,
      peakEquity: 3000,
      dailyStartingEquity: 3000
    }),
    [],
    {
      ...candle("2026-01-01T02:00:00.000Z", 101, 98.5, 100),
      high: 110
    },
    emaTrendPullbackStrategy
  );
  assert.equal(intrabarNewPeakDrawdown.trades[0].reason, "MAX_DRAWDOWN_LIMIT");
  assert.equal(intrabarNewPeakDrawdown.trades[0].executionPrice, 99 * 0.9995);
  assert.equal(intrabarNewPeakDrawdown.account.peakEquity, 3300);

  const intrabarThresholdAboveOpen = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 1,
      averageEntryPrice: 85,
      equity: 85,
      peakEquity: 85,
      dailyStartingEquity: 82
    }),
    [],
    {
      ...candle("2026-01-01T02:00:00.000Z", 80, 85, 86),
      high: 100
    },
    emaTrendPullbackStrategy
  );
  assert.equal(intrabarThresholdAboveOpen.trades.length, 1);
  assert.equal(
    intrabarThresholdAboveOpen.trades[0].reason,
    "MAX_DRAWDOWN_LIMIT"
  );
  assert.equal(
    intrabarThresholdAboveOpen.trades[0].executionPrice,
    90 * 0.9995
  );
  assert.equal(intrabarThresholdAboveOpen.account.assetQuantity, 0);
  assert.equal(intrabarThresholdAboveOpen.account.maxDrawdownLocked, true);
  assert.equal(intrabarThresholdAboveOpen.account.peakEquity, 100);

  const validIntrabarThresholdAboveOpen = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 1,
      averageEntryPrice: 85,
      equity: 85,
      peakEquity: 85,
      dailyStartingEquity: 82
    }),
    [],
    {
      ...candle("2026-01-01T02:00:00.000Z", 80, 80, 86),
      high: 100
    },
    emaTrendPullbackStrategy
  );
  assert.equal(validIntrabarThresholdAboveOpen.trades.length, 1);
  assert.equal(
    validIntrabarThresholdAboveOpen.trades[0].reason,
    "MAX_DRAWDOWN_LIMIT"
  );
  assert.equal(
    validIntrabarThresholdAboveOpen.trades[0].executionPrice,
    90 * 0.9995
  );
  assert.equal(validIntrabarThresholdAboveOpen.account.assetQuantity, 0);
  assert.equal(validIntrabarThresholdAboveOpen.account.maxDrawdownLocked, true);
  assert.equal(validIntrabarThresholdAboveOpen.account.peakEquity, 100);

  const independentAccount = processHeldPosition(
    {
      id: "independent-account",
      dailyStartingEquity: 2800
    },
    candle("2026-01-01T02:00:00.000Z", 100, 97, 99)
  );
  assert.equal(independentAccount.trades.length, 0);
  assert.equal(independentAccount.account.assetQuantity, 30);
  const otherAccount = processHeldPosition(
    { id: "breached-account" },
    candle("2026-01-01T02:00:00.000Z", 100, 97, 99)
  );
  assert.equal(otherAccount.trades[0].reason, "DAILY_LOSS_LIMIT");
  assert.equal(otherAccount.trades[0].accountId, "breached-account");

  const lockedAccountEntry = processPaperCandle(
    createAccount({
      maxDrawdownLocked: true,
      pendingAction: "BUY",
      pendingReason: "locked account entry",
      pendingStopLoss: 90
    }),
    [],
    entryCandle,
    emaTrendPullbackStrategy
  );
  assert.equal(lockedAccountEntry.trades.length, 0);
  assert.equal(lockedAccountEntry.account.maxDrawdownLocked, true);

  const rolloverGap = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 30,
      averageEntryPrice: 100,
      equity: 3000,
      peakEquity: 3050,
      dailyStartingEquity: 3000,
      currentDay: "2026-01-01"
    }),
    [],
    candle("2026-01-02T00:00:00.000Z", 96, 95, 96),
    emaTrendPullbackStrategy
  );
  assert.equal(rolloverGap.trades[0].reason, "DAILY_LOSS_LIMIT");
  assert.equal(rolloverGap.account.dailyStartingEquity, 3000);
  assert.equal(rolloverGap.account.currentDay, "2026-01-02");

  const entryFeeBreach = processPaperCandle(
    createAccount({
      cash: 970.001,
      pendingAction: "BUY",
      pendingReason: "fee threshold test",
      pendingStopLoss: 90
    }),
    [],
    entryCandle,
    emaTrendPullbackStrategy
  );
  assert.deepEqual(
    entryFeeBreach.trades.map((trade) => trade.action),
    ["BUY", "SELL"]
  );
  assert.equal(entryFeeBreach.trades[1].reason, "DAILY_LOSS_LIMIT");
  assert.equal(entryFeeBreach.account.assetQuantity, 0);

  const dailyThresholdEntry = (cash: number) =>
    processPaperCandle(
      createAccount({
        cash,
        pendingAction: "BUY",
        pendingReason: "daily threshold entry",
        pendingStopLoss: 90
      }),
      [],
      entryCandle,
      emaTrendPullbackStrategy
    );
  assert.equal(dailyThresholdEntry(970.01).trades[0]?.action, "BUY");
  assert.equal(dailyThresholdEntry(970.01).trades[1]?.reason, "DAILY_LOSS_LIMIT");
  assert.equal(dailyThresholdEntry(970).trades.length, 0);
  assert.equal(dailyThresholdEntry(969.99).trades.length, 0);

  const drawdownThresholdEntry = (cash: number) =>
    processPaperCandle(
      createAccount({
        cash,
        dailyStartingEquity: cash,
        pendingAction: "BUY",
        pendingReason: "drawdown threshold entry",
        pendingStopLoss: 90
      }),
      [],
      entryCandle,
      emaTrendPullbackStrategy
    );
  assert.equal(drawdownThresholdEntry(900.01).trades[0]?.action, "BUY");
  assert.equal(
    drawdownThresholdEntry(900.01).trades[1]?.reason,
    "MAX_DRAWDOWN_LIMIT"
  );
  assert.equal(drawdownThresholdEntry(900.01).account.maxDrawdownLocked, true);
  assert.equal(drawdownThresholdEntry(900).trades.length, 0);
  assert.equal(drawdownThresholdEntry(899.99).trades.length, 0);

  const riskAndStopLossExit = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 30,
      averageEntryPrice: 100,
      stopLossPrice: 95,
      equity: 3000,
      peakEquity: 3050,
      dailyStartingEquity: 3000
    }),
    [],
    candle("2026-01-01T02:00:00.000Z", 100, 90, 95),
    emaTrendPullbackStrategy
  );
  assert.equal(riskAndStopLossExit.trades.length, 1);
  assert.equal(riskAndStopLossExit.trades[0].reason, "DAILY_LOSS_LIMIT");

  const strategyAndRiskExit = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 30,
      averageEntryPrice: 100,
      equity: 3000,
      peakEquity: 3050,
      dailyStartingEquity: 3000,
      pendingAction: "SELL",
      pendingReason: "strategy exit"
    }),
    [],
    candle("2026-01-01T02:00:00.000Z", 96, 95, 96),
    emaTrendPullbackStrategy
  );
  assert.equal(strategyAndRiskExit.trades.length, 1);
  assert.equal(strategyAndRiskExit.trades[0].reason, "DAILY_LOSS_LIMIT");

  const pausedPosition = processPaperCandle(
    createAccount({
      cash: 900,
      assetQuantity: 1,
      averageEntryPrice: 100,
      stopLossPrice: 99,
      equity: 1000,
      pendingAction: "SELL",
      pendingReason: "paused strategy exit"
    }),
    [],
    candle("2026-01-01T02:00:00.000Z", 100, 99, 100),
    emaTrendPullbackStrategy,
    undefined,
    false
  );
  assert.equal(pausedPosition.trades.length, 1);
  assert.equal(pausedPosition.trades[0].reason, "ATR stop-loss triggered");
  assert.equal(pausedPosition.trades[0].executionPrice, 99 * 0.9995);
  assert.equal(pausedPosition.account.assetQuantity, 0);

  const pausedStrategyExit = processPaperCandle(
    createAccount({
      cash: 900,
      assetQuantity: 1,
      averageEntryPrice: 100,
      equity: 1000,
      pendingAction: "SELL",
      pendingReason: "paused strategy exit"
    }),
    [],
    candle("2026-01-01T02:00:00.000Z", 100, 100, 100),
    emaTrendPullbackStrategy,
    undefined,
    false
  );
  assert.equal(pausedStrategyExit.trades.length, 0);
  assert.equal(pausedStrategyExit.account.assetQuantity, 1);
  assert.equal(pausedStrategyExit.decision.action, "HOLD");

  const pausedEntry = processPaperCandle(
    createAccount({
      pendingAction: "BUY",
      pendingReason: "paused strategy entry",
      pendingStopLoss: 90
    }),
    [],
    entryCandle,
    emaTrendPullbackStrategy,
    undefined,
    false
  );
  assert.equal(pausedEntry.trades.length, 0);
  assert.equal(pausedEntry.account.assetQuantity, 0);
  assert.equal(pausedEntry.decision.action, "HOLD");

  const pausedRiskExit = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 30,
      averageEntryPrice: 100,
      equity: 3000,
      peakEquity: 3050,
      dailyStartingEquity: 3000,
      pendingAction: "SELL",
      pendingReason: "paused strategy exit"
    }),
    [],
    candle("2026-01-01T02:00:00.000Z", 100, 97, 99),
    emaTrendPullbackStrategy,
    undefined,
    false
  );
  assert.equal(pausedRiskExit.trades.length, 1);
  assert.equal(pausedRiskExit.trades[0].reason, "DAILY_LOSS_LIMIT");

  const pausedDrawdownExit = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 30,
      averageEntryPrice: 100,
      equity: 3000,
      peakEquity: 3050,
      dailyStartingEquity: 2500
    }),
    [],
    candle("2026-01-01T02:00:00.000Z", 100, 90, 95),
    emaTrendPullbackStrategy,
    undefined,
    false
  );
  assert.equal(pausedDrawdownExit.trades.length, 1);
  assert.equal(pausedDrawdownExit.trades[0].reason, "MAX_DRAWDOWN_LIMIT");
  assert.equal(pausedDrawdownExit.account.assetQuantity, 0);
  assert.equal(pausedDrawdownExit.account.maxDrawdownLocked, true);

  const pausedLiquidation = processPaperCandle(
    createAccount({
      marketType: "USD_M_FUTURES",
      cash: 900,
      assetQuantity: 1,
      averageEntryPrice: 100,
      stopLossPrice: 0.1,
      isolatedMargin: 100,
      equity: 900.6,
      peakEquity: 900.6,
      dailyStartingEquity: 900.6
    }),
    [],
    candle("2026-01-01T04:00:00.000Z", 0.6, 0.4, 0.6),
    emaTrendPullbackStrategy,
    undefined,
    false
  );
  assert.equal(pausedLiquidation.trades.length, 1);
  assert.match(pausedLiquidation.trades[0].reason, /liquidation/);
  assert.equal(pausedLiquidation.account.assetQuantity, 0);

  const pausedFunding = processPaperCandle(
    createAccount({
      marketType: "USD_M_FUTURES",
      cash: 900,
      assetQuantity: 1,
      averageEntryPrice: 100,
      isolatedMargin: 100,
      equity: 1000,
      peakEquity: 1000,
      dailyStartingEquity: 1000
    }),
    [],
    candle("2026-01-01T08:00:00.000Z", 100, 99, 100),
    emaTrendPullbackStrategy,
    0.001,
    false
  );
  assert.equal(pausedFunding.trades[0].action, "FUNDING");
  assert.equal(pausedFunding.trades[0].fundingAmount, -0.1);
  assert.equal(pausedFunding.account.assetQuantity, 1);

  const spotExit = processPaperCandle(
    {
      ...createAccount(),
      ...spotEntry.account,
      id: "paper-test",
      pendingAction: "SELL",
      pendingReason: "test exit"
    },
    [],
    candle("2026-01-01T02:00:00.000Z", 105, 104, 106),
    emaTrendPullbackStrategy
  );

  assert.equal(spotExit.trades[0].action, "SELL");
  assert.equal(spotExit.account.assetQuantity, 0);
  assert.ok(spotExit.account.cash > 1000);

  const futuresEntry = processPaperCandle(
    createAccount({
      marketType: "USD_M_FUTURES",
      pendingAction: "BUY",
      pendingReason: "test futures entry",
      pendingStopLoss: 90
    }),
    [],
    entryCandle,
    emaTrendPullbackStrategy
  );

  assert.equal(futuresEntry.trades[0].action, "BUY");
  assert.ok(futuresEntry.account.isolatedMargin > 0);
  assert.ok(futuresEntry.account.cash < 1000);

  const funding = processPaperCandle(
    createAccount({
      marketType: "USD_M_FUTURES",
      cash: 900,
      assetQuantity: 1,
      averageEntryPrice: 100,
      stopLossPrice: 90,
      isolatedMargin: 100
    }),
    [],
    candle("2026-01-01T08:00:00.000Z", 100, 99, 100),
    emaTrendPullbackStrategy,
    0.001
  );

  assert.equal(funding.trades[0].action, "FUNDING");
  assert.equal(funding.trades[0].fundingAmount, -0.1);
  assert.equal(funding.account.isolatedMargin, 99.9);

  const fundingBreach = processPaperCandle(
    createAccount({
      marketType: "USD_M_FUTURES",
      initialCapital: 100,
      cash: 0,
      equity: 100,
      assetQuantity: 1,
      averageEntryPrice: 100,
      isolatedMargin: 100,
      peakEquity: 107,
      dailyStartingEquity: 100,
      currentDay: "2026-01-01"
    }),
    [],
    candle("2026-01-02T00:00:00.000Z", 100, 99, 100),
    emaTrendPullbackStrategy,
    0.031
  );
  assert.deepEqual(
    fundingBreach.trades.map((trade) => trade.action),
    ["FUNDING", "SELL"]
  );
  assert.equal(fundingBreach.trades[1].reason, "DAILY_LOSS_LIMIT");
  assert.equal(fundingBreach.account.dailyStartingEquity, 100);
  assert.equal(fundingBreach.account.assetQuantity, 0);

  const liquidation = processPaperCandle(
    createAccount({
      marketType: "USD_M_FUTURES",
      cash: 900,
      assetQuantity: 1,
      averageEntryPrice: 100,
      stopLossPrice: 0.1,
      isolatedMargin: 100,
      dailyStartingEquity: 900.4
    }),
    [],
    candle("2026-01-01T09:00:00.000Z", 0.4, 0.3, 0.4),
    emaTrendPullbackStrategy
  );

  assert.equal(liquidation.trades[0].action, "SELL");
  assert.match(liquidation.trades[0].reason, /liquidation/);
  assert.equal(liquidation.account.assetQuantity, 0);

  assert.throws(
    () =>
      processPaperCandle(
        createAccount({
          marketType: "USD_M_FUTURES",
          assetQuantity: 1,
          averageEntryPrice: 100,
          isolatedMargin: 100
        }),
        [],
        candle("2026-01-01T08:00:00.000Z", 100, 99, 100),
        emaTrendPullbackStrategy
      ),
    /funding rate is required/
  );

  // Generate enough declining candles so fastEMA < slowEMA (strategy returns SELL).
  function decliningCandles(count: number, startClose: number, endClose: number): Candle[] {
    const candles: Candle[] = [];
    const step = (startClose - endClose) / Math.max(count - 1, 1);
    const baseTime = Date.parse("2026-01-01T00:00:00.000Z");
    for (let i = 0; i < count; i++) {
      const close = startClose - step * i;
      const openTime = new Date(baseTime + i * 3_600_000).toISOString();
      candles.push(candle(openTime, close + 1, close - 1, close));
    }
    return candles;
  }

  const sellSignalCandles = decliningCandles(
    emaTrendPullbackStrategy.minimumCandles,
    100,
    80
  );

  // SELL signal with zero position: no trade, pending state remains clear.
  const sellNoPosition = processPaperCandle(
    createAccount({
      cash: 1000,
      assetQuantity: 0,
      averageEntryPrice: null,
      equity: 1000,
      peakEquity: 1000,
      dailyStartingEquity: 1000
    }),
    sellSignalCandles,
    candle("2026-01-02T01:00:00.000Z", 81, 80, 80),
    emaTrendPullbackStrategy
  );

  assert.equal(sellNoPosition.trades.length, 0);
  assert.equal(sellNoPosition.decision.action, "SELL");
  assert.equal(sellNoPosition.decision.reason, "EMA 50 fell below EMA 200");
  assert.equal(sellNoPosition.account.pendingAction, null);
  assert.equal(sellNoPosition.account.pendingReason, null);
  assert.equal(sellNoPosition.account.pendingStopLoss, null);
  assert.equal(sellNoPosition.account.pendingSignalOpenTime, null);
  assert.equal(sellNoPosition.account.assetQuantity, 0);

  // Repeated SELL signals with zero position: no trades, no pending state.
  const repeatedSell = processPaperCandle(
    createAccount({
      cash: 1000,
      assetQuantity: 0,
      averageEntryPrice: null,
      equity: 1000,
      peakEquity: 1000,
      dailyStartingEquity: 1000
    }),
    sellSignalCandles,
    candle("2026-01-02T02:00:00.000Z", 80, 79, 80),
    emaTrendPullbackStrategy
  );

  assert.equal(repeatedSell.trades.length, 0);
  assert.equal(repeatedSell.account.pendingAction, null);
  assert.equal(repeatedSell.decision.action, "SELL");

  // SELL pendingAction with an open position: existing closeLong behavior preserved.
  const sellPendingWithPosition = processPaperCandle(
    createAccount({
      cash: 0,
      assetQuantity: 10,
      averageEntryPrice: 80,
      equity: 800,
      peakEquity: 800,
      dailyStartingEquity: 800,
      pendingAction: "SELL",
      pendingReason: "strategy exit",
      pendingStopLoss: null
    }),
    [],
    candle("2026-01-01T02:00:00.000Z", 85, 84, 85),
    emaTrendPullbackStrategy
  );

  assert.equal(sellPendingWithPosition.trades.length, 1);
  assert.equal(sellPendingWithPosition.trades[0].action, "SELL");
  assert.equal(sellPendingWithPosition.account.assetQuantity, 0);
  assert.equal(sellPendingWithPosition.account.pendingAction, null);

  console.log("Paper trading engine tests passed.");
});
