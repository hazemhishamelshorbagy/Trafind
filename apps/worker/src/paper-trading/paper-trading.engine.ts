import type { Candle, Strategy } from "../backtesting/backtest.types.js";

const RISK_PER_TRADE = 0.01;
const MAX_DAILY_LOSS = 0.03;
const MAX_DRAWDOWN = 0.1;
const MINIMUM_MAINTENANCE_MARGIN_RATE = 0.005;
const DAILY_LOSS_LIMIT_REASON = "DAILY_LOSS_LIMIT";
const MAX_DRAWDOWN_LIMIT_REASON = "MAX_DRAWDOWN_LIMIT";

type RiskLimitReason =
  | typeof DAILY_LOSS_LIMIT_REASON
  | typeof MAX_DRAWDOWN_LIMIT_REASON;

export interface PaperAccountState {
  id: string;
  marketType: "SPOT" | "USD_M_FUTURES";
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
  maxDrawdownLocked: boolean;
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
}

export interface PaperTradeDraft {
  accountId: string;
  candleOpenTime: Date;
  action: "BUY" | "SELL" | "FUNDING";
  executionPrice: number;
  quantity: number;
  fee: number;
  fundingAmount: number;
  realizedPnl: number;
  reason: string;
}

export interface PaperCandleResult {
  account: Omit<PaperAccountState, "id">;
  trades: PaperTradeDraft[];
}

function markEquity(account: PaperAccountState, price: number) {
  const unrealizedPnl = account.averageEntryPrice === null
    ? 0
    : (price - account.averageEntryPrice) * account.assetQuantity;

  return account.marketType === "SPOT"
    ? account.cash + account.assetQuantity * price
    : account.cash + account.isolatedMargin + unrealizedPnl;
}

function getRiskLimitReason(
  account: PaperAccountState,
  price: number
): RiskLimitReason | null {
  if (account.maxDrawdownLocked) {
    return MAX_DRAWDOWN_LIMIT_REASON;
  }

  const equity = markEquity(account, price);
  if (
    (account.peakEquity - equity) / account.peakEquity >=
    MAX_DRAWDOWN
  ) {
    return MAX_DRAWDOWN_LIMIT_REASON;
  }

  if (
    (account.dailyStartingEquity - equity) / account.dailyStartingEquity >=
    MAX_DAILY_LOSS
  ) {
    return DAILY_LOSS_LIMIT_REASON;
  }

  return null;
}

function getRiskThresholdPrice(
  account: PaperAccountState,
  targetEquity: number
): number | null {
  if (account.assetQuantity <= 0 || account.averageEntryPrice === null) {
    return null;
  }

  const equityWithoutMarkPrice =
    account.marketType === "SPOT"
      ? account.cash
      : account.cash +
        account.isolatedMargin -
        account.averageEntryPrice * account.assetQuantity;

  return (
    (targetEquity - equityWithoutMarkPrice) / account.assetQuantity
  );
}

function getIntrabarRiskExit(
  account: PaperAccountState,
  candle: Candle
): { referencePrice: number; reason: RiskLimitReason } | null {
  if (account.maxDrawdownLocked) {
    return null;
  }

  const candidates: Array<{
    referencePrice: number;
    reason: RiskLimitReason;
  }> = [];
  const thresholds: Array<{
    equity: number;
    reason: RiskLimitReason;
  }> = [
    {
      equity: account.peakEquity * (1 - MAX_DRAWDOWN),
      reason: MAX_DRAWDOWN_LIMIT_REASON
    },
    {
      equity: account.dailyStartingEquity * (1 - MAX_DAILY_LOSS),
      reason: DAILY_LOSS_LIMIT_REASON
    }
  ];

  for (const threshold of thresholds) {
    const referencePrice = getRiskThresholdPrice(account, threshold.equity);
    if (
      referencePrice !== null &&
      candle.low <= referencePrice
    ) {
      candidates.push({
        referencePrice,
        reason: threshold.reason
      });
    }
  }

  // OHLC cannot order extrema; assume the high precedes the low and use the first downward crossing.
  candidates.sort(
    (left, right) =>
      right.referencePrice - left.referencePrice ||
      (left.reason === MAX_DRAWDOWN_LIMIT_REASON ? -1 : 1)
  );
  return candidates[0] ?? null;
}

function liquidationPrice(account: PaperAccountState) {
  if (
    account.marketType !== "USD_M_FUTURES" ||
    account.averageEntryPrice === null
  ) {
    return null;
  }

  return account.averageEntryPrice *
    (1 - 1 / account.leverage + MINIMUM_MAINTENANCE_MARGIN_RATE) /
    (1 - MINIMUM_MAINTENANCE_MARGIN_RATE);
}

export function processPaperCandle(
  account: PaperAccountState,
  history: Candle[],
  candle: Candle,
  strategy: Strategy,
  fundingRate?: number,
  allowStrategyActions = true
): PaperCandleResult {
  if (
    account.marketType === "USD_M_FUTURES" &&
    account.leverage !== 1
  ) {
    throw new Error("Paper USD-M Futures accounts must use 1x leverage");
  }

  if (
    !Number.isFinite(candle.open) ||
    !Number.isFinite(candle.high) ||
    !Number.isFinite(candle.low) ||
    !Number.isFinite(candle.close) ||
    candle.open <= 0 ||
    candle.high <= 0 ||
    candle.low <= 0 ||
    candle.close <= 0
  ) {
    throw new Error("Invalid candle prices for paper execution");
  }

  const next = { ...account };
  const trades: PaperTradeDraft[] = [];
  const day = candle.openTime.toISOString().slice(0, 10);

  function recordTrade(
    action: PaperTradeDraft["action"],
    executionPrice: number,
    quantity: number,
    fee: number,
    fundingAmount: number,
    realizedPnl: number,
    reason: string
  ) {
    trades.push({
      accountId: account.id,
      candleOpenTime: candle.openTime,
      action,
      executionPrice,
      quantity,
      fee,
      fundingAmount,
      realizedPnl,
      reason
    });
  }

  function closeLong(expectedPrice: number, reason: string) {
    if (next.assetQuantity <= 0 || next.averageEntryPrice === null) {
      return;
    }

    const executionPrice = expectedPrice * (1 - next.slippageRate);
    const quantity = next.assetQuantity;
    const fee = executionPrice * quantity * next.feeRate;
    const grossPnl = (executionPrice - next.averageEntryPrice) * quantity;

    if (next.marketType === "SPOT") {
      next.cash += executionPrice * quantity - fee;
    } else {
      next.cash += next.isolatedMargin + grossPnl - fee;
      next.isolatedMargin = 0;
    }

    const realizedPnl = grossPnl - fee;
    next.realizedPnl += realizedPnl;
    recordTrade("SELL", executionPrice, quantity, fee, 0, realizedPnl, reason);
    next.assetQuantity = 0;
    next.averageEntryPrice = null;
    next.stopLossPrice = null;

    const equityAfterClose = markEquity(next, executionPrice);
    if (
      (next.peakEquity - equityAfterClose) / next.peakEquity >=
      MAX_DRAWDOWN
    ) {
      next.maxDrawdownLocked = true;
    }
  }

  if (day !== next.currentDay) {
    next.currentDay = day;
    // The prior close is the last equity mark before this UTC day's opening gap.
    next.dailyStartingEquity = next.equity;
  }

  if (
    next.marketType === "USD_M_FUTURES" &&
    next.assetQuantity > 0 &&
    candle.openTime.getUTCHours() % 8 === 0
  ) {
    if (fundingRate === undefined || !Number.isFinite(fundingRate)) {
      throw new Error("A valid Binance funding rate is required");
    }

    const fundingAmount =
      -next.assetQuantity * candle.open * fundingRate;
    next.isolatedMargin += fundingAmount;
    next.realizedPnl += fundingAmount;
    recordTrade(
      "FUNDING",
      candle.open,
      next.assetQuantity,
      0,
      fundingAmount,
      fundingAmount,
      `Binance funding rate ${fundingRate}`
    );
  }

  const openingRiskReason =
    next.assetQuantity > 0
      ? getRiskLimitReason(next, candle.open)
      : null;

  if (openingRiskReason !== null && next.assetQuantity > 0) {
    closeLong(candle.open, openingRiskReason);
  } else if (
    allowStrategyActions &&
    next.pendingAction === "SELL" &&
    next.assetQuantity > 0
  ) {
    closeLong(candle.open, next.pendingReason ?? "Strategy exit");
  } else if (
    next.pendingAction === "BUY" &&
    allowStrategyActions &&
    next.assetQuantity === 0 &&
    !next.maxDrawdownLocked &&
    next.pendingStopLoss !== null &&
    next.pendingStopLoss > 0 &&
    next.pendingStopLoss < candle.open
  ) {
    const executionPrice = candle.open * (1 + next.slippageRate);
    const stopExecutionPrice =
      next.pendingStopLoss * (1 - next.slippageRate);
    const riskPerUnit =
      executionPrice * (1 + next.feeRate) -
      stopExecutionPrice * (1 - next.feeRate);
    const equityAtEntry = markEquity(next, candle.open);
    const drawdown =
      (next.peakEquity - equityAtEntry) / next.peakEquity;
    const dailyLoss =
      (next.dailyStartingEquity - equityAtEntry) /
      next.dailyStartingEquity;

    if (
      riskPerUnit > 0 &&
      equityAtEntry > 0 &&
      drawdown < MAX_DRAWDOWN &&
      dailyLoss < MAX_DAILY_LOSS
    ) {
      const riskQuantity = equityAtEntry * RISK_PER_TRADE / riskPerUnit;
      const capitalPerUnit = executionPrice *
        (next.marketType === "SPOT" ? 1 + next.feeRate : 1 / next.leverage + next.feeRate);
      const capitalQuantity = next.cash / capitalPerUnit;
      const quantity = Math.min(riskQuantity, capitalQuantity);

      if (quantity > 0 && Number.isFinite(quantity)) {
        const notional = executionPrice * quantity;
        const fee = notional * next.feeRate;

        if (next.marketType === "SPOT") {
          next.cash -= notional + fee;
        } else {
          const margin = notional / next.leverage;
          next.cash -= margin + fee;
          next.isolatedMargin += margin;
        }

        next.assetQuantity = quantity;
        next.averageEntryPrice = executionPrice;
        next.stopLossPrice = next.pendingStopLoss;
        next.realizedPnl -= fee;
        recordTrade(
          "BUY",
          executionPrice,
          quantity,
          fee,
          0,
          -fee,
          next.pendingReason ?? "Strategy entry"
        );
      }
    }
  }

  next.pendingAction = null;
  next.pendingReason = null;
  next.pendingStopLoss = null;
  next.pendingSignalOpenTime = null;

  const postCostRiskReason =
    next.assetQuantity > 0
      ? getRiskLimitReason(next, candle.open)
      : null;
  if (postCostRiskReason !== null && next.assetQuantity > 0) {
    closeLong(candle.open, postCostRiskReason);
  }

  if (next.assetQuantity > 0) {
    next.peakEquity = Math.max(
      next.peakEquity,
      markEquity(next, candle.high)
    );
  }

  const estimatedLiquidationPrice = liquidationPrice(next);
  const intrabarRiskExit = getIntrabarRiskExit(next, candle);
  let regularExit: { referencePrice: number; reason: string } | null = null;

  if (
    estimatedLiquidationPrice !== null &&
    candle.open <= estimatedLiquidationPrice &&
    candle.low <= estimatedLiquidationPrice
  ) {
    regularExit = {
      referencePrice: estimatedLiquidationPrice,
      reason: "Estimated 0.5% maintenance-margin liquidation"
    };
  } else if (
    next.assetQuantity > 0 &&
    next.stopLossPrice !== null &&
    candle.low <= next.stopLossPrice
  ) {
    regularExit = {
      referencePrice:
        candle.open < next.stopLossPrice
          ? candle.open
          : next.stopLossPrice,
      reason: "ATR stop-loss triggered"
    };
  } else if (
    estimatedLiquidationPrice !== null &&
    candle.low <= estimatedLiquidationPrice
  ) {
    regularExit = {
      referencePrice: estimatedLiquidationPrice,
      reason: "Estimated 0.5% maintenance-margin liquidation"
    };
  }

  if (
    intrabarRiskExit !== null &&
    (regularExit === null ||
      intrabarRiskExit.referencePrice >= regularExit.referencePrice)
  ) {
    closeLong(intrabarRiskExit.referencePrice, intrabarRiskExit.reason);
  } else if (regularExit !== null) {
    closeLong(regularExit.referencePrice, regularExit.reason);
  }

  const signal = allowStrategyActions
    ? strategy.analyze(history)
    : { action: "HOLD" as const, reason: "Account paused" };
  if (signal.action !== "HOLD") {
    next.pendingAction = signal.action;
    next.pendingReason = signal.reason;
    next.pendingStopLoss = signal.stopLoss ?? null;
    next.pendingSignalOpenTime = candle.openTime;
  }

  next.lastMarkPrice = candle.close;
  next.equity = markEquity(next, candle.close);
  next.peakEquity = Math.max(next.peakEquity, next.equity);
  if (
    (next.peakEquity - next.equity) / next.peakEquity >=
    MAX_DRAWDOWN
  ) {
    next.maxDrawdownLocked = true;
  }

  const { id: _id, ...accountSnapshot } = next;
  return {
    account: accountSnapshot,
    trades
  };
}
