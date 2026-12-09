/**
 * What: Processes one closed candle for a simulated trading account.
 * Why: This is the single implementation of entries, sizing, fees, slippage,
 * stops, risk-limit exits, funding, and liquidation. Paper trading calls it
 * per candle and the backtest replays it over history, so both always agree.
 */
import type { Candle, Strategy } from "../backtesting/backtest.types.js";
import {
  calculatePaperRiskMetrics,
  calculatePaperUnrealizedPnl,
  DAILY_LOSS_LIMIT_REASON,
  MAX_DAILY_LOSS,
  MAX_DRAWDOWN,
  MAX_DRAWDOWN_LIMIT_REASON,
} from "./risk-metrics.js";
import {
  fitEntryQuantity,
  floorToStep,
  validateSymbolRules,
  type EntryRejection,
  type SymbolRules,
} from "./symbol-rules.js";

const MINIMUM_MAINTENANCE_MARGIN_RATE = 0.005;
export const LIQUIDATION_REASON = "Estimated 0.5% maintenance-margin liquidation";
export const STOP_LOSS_REASON = "ATR stop-loss triggered";

type RiskLimitReason =
  | typeof DAILY_LOSS_LIMIT_REASON
  | typeof MAX_DRAWDOWN_LIMIT_REASON;

const FUNDING_INTERVAL_MS = 8 * 60 * 60 * 1000;
/** Binance pays funding on whole hours, so a longer candle could hide events. */
const MAX_FUTURES_CANDLE_MS = 60 * 60 * 1000;

/**
 * True at exactly 00:00, 08:00, and 16:00 UTC, when every contract pays funding
 * and a rate is therefore mandatory. Contracts that pay more often also have a
 * rate at other times; the engine charges funding whenever it is given one.
 */
export function isFundingTime(time: Date): boolean {
  return time.getTime() % FUNDING_INTERVAL_MS === 0;
}

export interface PaperRiskConfig {
  /** Fraction of equity lost if the stop is hit, after fees and slippage. */
  riskPerTrade: number;
  /** Daily loss fraction that closes the position and blocks entries for the UTC day. */
  maxDailyLoss: number;
  /** Drawdown from peak that closes the position and locks the account. */
  maxDrawdown: number;
}

export const DEFAULT_PAPER_RISK_CONFIG: Readonly<PaperRiskConfig> = {
  riskPerTrade: 0.01,
  maxDailyLoss: MAX_DAILY_LOSS,
  maxDrawdown: MAX_DRAWDOWN,
};

export function validatePaperRiskConfig(config: PaperRiskConfig): void {
  for (const [name, value] of Object.entries(config)) {
    if (!Number.isFinite(value) || value <= 0 || value > 1) {
      throw new Error(`Invalid risk configuration: ${name} must be in (0, 1]`);
    }
  }
}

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
export interface PaperStrategyDecision {
  action: "BUY" | "SELL" | "HOLD";
  reason: string;
  stopLoss: number | null;
}

export interface PaperCandleResult {
  account: Omit<PaperAccountState, "id">;
  trades: PaperTradeDraft[];
  decision: PaperStrategyDecision;
  /** Set when an entry was due but the exchange's order rules would refuse it. */
  rejectedEntry: EntryRejection | null;
}


function markEquity(account: PaperAccountState, price: number) {
  const unrealizedPnl = calculatePaperUnrealizedPnl(
    account.assetQuantity,
    account.averageEntryPrice,
    price,
  ) ?? 0;

  return account.marketType === "SPOT"
    ? account.cash + account.assetQuantity * price
    : account.cash + account.isolatedMargin + unrealizedPnl;
}

function getRiskLimitReason(
  account: PaperAccountState,
  price: number,
  risk: PaperRiskConfig,
): RiskLimitReason | null {
  if (account.maxDrawdownLocked) {
    return MAX_DRAWDOWN_LIMIT_REASON;
  }

  const riskMetrics = calculatePaperRiskMetrics({
    equity: markEquity(account, price),
    peakEquity: account.peakEquity,
    dailyStartingEquity: account.dailyStartingEquity,
    maxDrawdownLocked: account.maxDrawdownLocked,
  });
  if (riskMetrics.currentDrawdownRatio >= risk.maxDrawdown) {
    return MAX_DRAWDOWN_LIMIT_REASON;
  }

  if (riskMetrics.dailyLossRatio >= risk.maxDailyLoss) {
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
  candle: Candle,
  risk: PaperRiskConfig,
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
      equity: account.peakEquity * (1 - risk.maxDrawdown),
      reason: MAX_DRAWDOWN_LIMIT_REASON
    },
    {
      equity: account.dailyStartingEquity * (1 - risk.maxDailyLoss),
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

function recordTrade(
  trades: PaperTradeDraft[],
  accountId: string,
  candle: Candle,
  action: PaperTradeDraft["action"],
  executionPrice: number,
  quantity: number,
  fee: number,
  fundingAmount: number,
  realizedPnl: number,
  reason: string
) {
  trades.push({
    accountId,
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

/** Sells the whole long position at expectedPrice less slippage and fee. */
function closeLong(
  next: PaperAccountState,
  trades: PaperTradeDraft[],
  candle: Candle,
  expectedPrice: number,
  reason: string,
  risk: PaperRiskConfig,
) {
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
  recordTrade(trades, next.id, candle, "SELL", executionPrice, quantity, fee, 0, realizedPnl, reason);
  next.assetQuantity = 0;
  next.averageEntryPrice = null;
  next.stopLossPrice = null;

  const closeRiskMetrics = calculatePaperRiskMetrics({
    equity: markEquity(next, executionPrice),
    peakEquity: next.peakEquity,
    dailyStartingEquity: next.dailyStartingEquity,
    maxDrawdownLocked: next.maxDrawdownLocked,
  });
  if (closeRiskMetrics.currentDrawdownRatio >= risk.maxDrawdown) {
    next.maxDrawdownLocked = true;
  }
}

function validateCandle(candle: Candle): void {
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
}

/** How many candles a strategy needs loaded to see its full history. */
export function getStrategyHistoryLength(
  strategy: Pick<Strategy, "minimumCandles" | "lookbackCandles">,
): number {
  return strategy.lookbackCandles ?? strategy.minimumCandles;
}

/** The candles a strategy may see when candles[endIndex] has just closed. */
export function selectStrategyHistory(
  strategy: Strategy,
  candles: Candle[],
  endIndex: number = candles.length - 1,
): Candle[] {
  const { lookbackCandles } = strategy;
  if (lookbackCandles === undefined) {
    return candles.slice(0, endIndex + 1);
  }
  if (!Number.isInteger(lookbackCandles) || lookbackCandles < strategy.minimumCandles) {
    throw new Error("lookbackCandles must be an integer of at least minimumCandles");
  }
  return candles.slice(Math.max(0, endIndex + 1 - lookbackCandles), endIndex + 1);
}

export function processPaperCandle(
  account: PaperAccountState,
  history: Candle[],
  candle: Candle,
  strategy: Strategy,
  /** Rate of the funding event at exactly this candle's open, if there was one. */
  fundingRate?: number,
  allowStrategyActions = true,
  risk: PaperRiskConfig = DEFAULT_PAPER_RISK_CONFIG,
  /** Exchange order rules for entries; null sizes entries without rounding. */
  rules: SymbolRules | null = null,
): PaperCandleResult {
  if (
    account.marketType === "USD_M_FUTURES" &&
    account.leverage !== 1
  ) {
    throw new Error("Paper USD-M Futures accounts must use 1x leverage");
  }

  validateCandle(candle);
  if (
    account.marketType === "USD_M_FUTURES" &&
    candle.closeTime.getTime() - candle.openTime.getTime() > MAX_FUTURES_CANDLE_MS
  ) {
    throw new Error("Futures accounts need candles of one hour or less to charge funding");
  }
  validatePaperRiskConfig(risk);
  if (rules) {
    validateSymbolRules(rules);
  }

  const next = { ...account };
  let rejectedEntry: EntryRejection | null = null;
  // Round the stop first, so the position is sized for the stop really used.
  const entryStopLoss =
    next.pendingStopLoss !== null && rules
      ? floorToStep(next.pendingStopLoss, rules.tickSize)
      : next.pendingStopLoss;
  const trades: PaperTradeDraft[] = [];
  const day = candle.openTime.toISOString().slice(0, 10);

  if (day !== next.currentDay) {
    next.currentDay = day;
    // The prior close is the last equity mark before this UTC day's opening gap.
    next.dailyStartingEquity = next.equity;
  }

  if (
    next.marketType === "USD_M_FUTURES" &&
    next.assetQuantity > 0 &&
    (fundingRate !== undefined || isFundingTime(candle.openTime))
  ) {
    if (fundingRate === undefined || !Number.isFinite(fundingRate)) {
      throw new Error("A valid Binance funding rate is required");
    }

    const fundingAmount =
      -next.assetQuantity * candle.open * fundingRate;
    next.isolatedMargin += fundingAmount;
    next.realizedPnl += fundingAmount;
    recordTrade(
      trades,
      next.id,
      candle,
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
      ? getRiskLimitReason(next, candle.open, risk)
      : null;

  if (openingRiskReason !== null && next.assetQuantity > 0) {
    closeLong(next, trades, candle, candle.open, openingRiskReason, risk);
  } else if (
    allowStrategyActions &&
    next.pendingAction === "SELL" &&
    next.assetQuantity > 0
  ) {
    closeLong(next, trades, candle, candle.open, next.pendingReason ?? "Strategy exit", risk);
  } else if (
    next.pendingAction === "BUY" &&
    allowStrategyActions &&
    next.assetQuantity === 0 &&
    !next.maxDrawdownLocked &&
    entryStopLoss !== null &&
    entryStopLoss > 0 &&
    entryStopLoss < candle.open
  ) {
    const executionPrice = candle.open * (1 + next.slippageRate);
    const stopExecutionPrice =
      entryStopLoss * (1 - next.slippageRate);
    const riskPerUnit =
      executionPrice * (1 + next.feeRate) -
      stopExecutionPrice * (1 - next.feeRate);
    const equityAtEntry = markEquity(next, candle.open);
    const entryRiskMetrics = calculatePaperRiskMetrics({
      equity: equityAtEntry,
      peakEquity: next.peakEquity,
      dailyStartingEquity: next.dailyStartingEquity,
      maxDrawdownLocked: next.maxDrawdownLocked,
    });

    if (
      riskPerUnit > 0 &&
      equityAtEntry > 0 &&
      entryRiskMetrics.currentDrawdownRatio < risk.maxDrawdown &&
      entryRiskMetrics.dailyLossRatio < risk.maxDailyLoss
    ) {
      const riskQuantity = equityAtEntry * risk.riskPerTrade / riskPerUnit;
      const capitalPerUnit = executionPrice *
        (next.marketType === "SPOT" ? 1 + next.feeRate : 1 / next.leverage + next.feeRate);
      const capitalQuantity = next.cash / capitalPerUnit;
      let quantity = Math.min(riskQuantity, capitalQuantity);

      if (rules && quantity > 0 && Number.isFinite(quantity)) {
        // Spot exits must meet the minimum value too, so check it at the stop.
        // Futures exits are reduce-only, which Binance exempts.
        const lowestPrice = next.marketType === "SPOT" ? entryStopLoss : candle.open;
        ({ quantity, rejection: rejectedEntry } = fitEntryQuantity(quantity, lowestPrice, rules));
      }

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
        next.stopLossPrice = entryStopLoss;
        next.realizedPnl -= fee;
        recordTrade(
          trades,
          next.id,
          candle,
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
      ? getRiskLimitReason(next, candle.open, risk)
      : null;
  if (postCostRiskReason !== null && next.assetQuantity > 0) {
    closeLong(next, trades, candle, candle.open, postCostRiskReason, risk);
  }

  if (next.assetQuantity > 0) {
    next.peakEquity = Math.max(
      next.peakEquity,
      markEquity(next, candle.high)
    );
  }

  const estimatedLiquidationPrice = liquidationPrice(next);
  const intrabarRiskExit = getIntrabarRiskExit(next, candle, risk);
  let regularExit: { referencePrice: number; reason: string } | null = null;

  if (
    estimatedLiquidationPrice !== null &&
    candle.open <= estimatedLiquidationPrice &&
    candle.low <= estimatedLiquidationPrice
  ) {
    regularExit = {
      referencePrice: estimatedLiquidationPrice,
      reason: LIQUIDATION_REASON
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
      reason: STOP_LOSS_REASON
    };
  } else if (
    estimatedLiquidationPrice !== null &&
    candle.low <= estimatedLiquidationPrice
  ) {
    regularExit = {
      referencePrice: estimatedLiquidationPrice,
      reason: LIQUIDATION_REASON
    };
  }

  if (
    intrabarRiskExit !== null &&
    (regularExit === null ||
      intrabarRiskExit.referencePrice >= regularExit.referencePrice)
  ) {
    closeLong(next, trades, candle, intrabarRiskExit.referencePrice, intrabarRiskExit.reason, risk);
  } else if (regularExit !== null) {
    closeLong(next, trades, candle, regularExit.referencePrice, regularExit.reason, risk);
  }

  const signal = allowStrategyActions
    ? strategy.analyze(selectStrategyHistory(strategy, history))
    : { action: "HOLD" as const, reason: "Account paused" };
  if (signal.action !== "HOLD") {
    if (signal.action === "SELL" && next.assetQuantity === 0) {
      // No open position to exit; do not set pending state for an unactionable SELL.
    } else {
      next.pendingAction = signal.action;
      next.pendingReason = signal.reason;
      next.pendingStopLoss = signal.stopLoss ?? null;
      next.pendingSignalOpenTime = candle.openTime;
    }
  }

  next.lastMarkPrice = candle.close;
  next.equity = markEquity(next, candle.close);
  next.peakEquity = Math.max(next.peakEquity, next.equity);
  const closingRiskMetrics = calculatePaperRiskMetrics({
    equity: next.equity,
    peakEquity: next.peakEquity,
    dailyStartingEquity: next.dailyStartingEquity,
    maxDrawdownLocked: next.maxDrawdownLocked,
  });
  if (closingRiskMetrics.currentDrawdownRatio >= risk.maxDrawdown) {
    next.maxDrawdownLocked = true;
  }

  const { id: _id, ...accountSnapshot } = next;
 return {
  account: accountSnapshot,
  trades,
  decision: {
    action: signal.action,
    reason: signal.reason,
    stopLoss: signal.stopLoss ?? null
  },
  rejectedEntry,
};
}

export interface NewPaperAccountInput {
  id: string;
  marketType: PaperAccountState["marketType"];
  initialCapital: number;
  feeRate: number;
  slippageRate: number;
  leverage?: number;
  /** Open time of the first candle; sets the starting UTC day. */
  startTime: Date;
}

/** A flat, unlocked account, matching how a new paper account starts. */
export function createPaperAccountState(input: NewPaperAccountInput): PaperAccountState {
  if (!Number.isFinite(input.initialCapital) || input.initialCapital <= 0) {
    throw new Error("Invalid initial capital");
  }
  if (!Number.isFinite(input.feeRate) || input.feeRate < 0 || input.feeRate >= 1) {
    throw new Error("Invalid fee rate");
  }
  if (!Number.isFinite(input.slippageRate) || input.slippageRate < 0 || input.slippageRate >= 1) {
    throw new Error("Invalid slippage rate");
  }

  return {
    id: input.id,
    marketType: input.marketType,
    initialCapital: input.initialCapital,
    cash: input.initialCapital,
    assetQuantity: 0,
    averageEntryPrice: null,
    stopLossPrice: null,
    isolatedMargin: 0,
    realizedPnl: 0,
    equity: input.initialCapital,
    lastMarkPrice: null,
    peakEquity: input.initialCapital,
    maxDrawdownLocked: false,
    dailyStartingEquity: input.initialCapital,
    currentDay: input.startTime.toISOString().slice(0, 10),
    pendingAction: null,
    pendingReason: null,
    pendingStopLoss: null,
    pendingSignalOpenTime: null,
    lastProcessedOpenTime: null,
    leverage: input.leverage ?? 1,
    feeRate: input.feeRate,
    slippageRate: input.slippageRate,
  };
}

/**
 * Closes any open position at `price` (with the usual slippage and fee) as
 * part of `candle`, without consulting the strategy. Used to end a backtest.
 */
export function closePaperPosition(
  account: PaperAccountState,
  candle: Candle,
  price: number,
  reason: string,
  risk: PaperRiskConfig = DEFAULT_PAPER_RISK_CONFIG,
): PaperCandleResult {
  validateCandle(candle);
  const next = { ...account };
  const trades: PaperTradeDraft[] = [];

  closeLong(next, trades, candle, price, reason, risk);

  next.pendingAction = null;
  next.pendingReason = null;
  next.pendingStopLoss = null;
  next.pendingSignalOpenTime = null;
  next.lastMarkPrice = price;
  next.equity = markEquity(next, price);

  const { id: _id, ...accountSnapshot } = next;
  return {
    account: accountSnapshot,
    trades,
    decision: { action: "HOLD", reason, stopLoss: null },
    rejectedEntry: null,
  };
}
