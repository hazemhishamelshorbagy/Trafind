/**
 * What: Processes one closed candle for a simulated trading account.
 * Why: This is the single implementation of entries, sizing, fees, slippage,
 * stops, risk-limit exits, funding, and liquidation. Paper trading calls it
 * per candle and the backtest replays it over history, so both always agree.
 */
import type { Candle, PositionSide, PositionTarget, Strategy, TradeTiming } from "../backtesting/backtest.types.js";
import {
  calculatePaperRiskMetrics,
  calculatePaperUnrealizedPnl,
  DAILY_LOSS_LIMIT_REASON,
  MAX_DAILY_LOSS,
  MAX_DRAWDOWN,
  MAX_DRAWDOWN_LIMIT_REASON,
} from "./risk-metrics.js";
import {
  ceilToStep,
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
  /** Negative while a Futures account is short. */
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
  /** Share of equity to hold from the next open. Not stored, so only backtests use it. */
  pendingExposure?: number;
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
  /** Give it to the next candle's call. Not stored, so only backtests pass it on. */
  timing: TradeTiming;
}

/** When the position was opened, or the last one closed, after this candle's fills. */
function updateTiming(
  timing: TradeTiming,
  quantityBefore: number,
  quantityAfter: number,
  trades: PaperTradeDraft[],
  candle: Candle,
): TradeTiming {
  // A position that opens and stops out inside one candle has an entry and an exit.
  const fills = trades.filter(({ action }) => action !== "FUNDING").length;
  if (fills === 0) {
    return timing;
  }
  if (quantityAfter === 0) {
    return { lastExitTime: candle.openTime };
  }
  return quantityBefore === 0 ? { ...timing, entryTime: candle.openTime } : timing;
}

export function getPositionSide(assetQuantity: number): PositionSide {
  return assetQuantity > 0 ? "LONG" : assetQuantity < 0 ? "SHORT" : "FLAT";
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
  if (account.assetQuantity === 0 || account.averageEntryPrice === null) {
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

interface IntrabarExit {
  referencePrice: number;
  reason: string;
}

/** The first limit, stop, or liquidation the price meets while moving against the position. */
function findIntrabarExit(
  account: PaperAccountState,
  candle: Candle,
  risk: PaperRiskConfig,
): IntrabarExit | null {
  if (account.assetQuantity === 0) {
    return null;
  }

  const isLong = account.assetQuantity > 0;
  const isReached = (price: number) =>
    isLong ? candle.low <= price : candle.high >= price;
  // In order of priority, for exits at the same price.
  const exits: Array<{ referencePrice: number | null; reason: string }> = [];

  if (!account.maxDrawdownLocked) {
    exits.push(
      {
        referencePrice: getRiskThresholdPrice(
          account,
          account.peakEquity * (1 - risk.maxDrawdown),
        ),
        reason: MAX_DRAWDOWN_LIMIT_REASON,
      },
      {
        referencePrice: getRiskThresholdPrice(
          account,
          account.dailyStartingEquity * (1 - risk.maxDailyLoss),
        ),
        reason: DAILY_LOSS_LIMIT_REASON,
      },
    );
  }
  exits.push(
    { referencePrice: liquidationPrice(account), reason: LIQUIDATION_REASON },
    { referencePrice: account.stopLossPrice, reason: STOP_LOSS_REASON },
  );

  const reached: IntrabarExit[] = [];
  for (const { referencePrice, reason } of exits) {
    if (referencePrice === null || !isReached(referencePrice)) {
      continue;
    }
    const stopGapped =
      reason === STOP_LOSS_REASON &&
      (isLong ? candle.open < referencePrice : candle.open > referencePrice);
    reached.push({ referencePrice: stopGapped ? candle.open : referencePrice, reason });
  }

  // OHLC cannot order extrema; assume the favorable one came first, so the price
  // then meets the exits from the nearest to the farthest. The sort is stable.
  reached.sort((left, right) =>
    isLong
      ? right.referencePrice - left.referencePrice
      : left.referencePrice - right.referencePrice,
  );
  return reached[0] ?? null;
}

function liquidationPrice(account: PaperAccountState) {
  if (
    account.marketType !== "USD_M_FUTURES" ||
    account.averageEntryPrice === null ||
    account.assetQuantity === 0
  ) {
    return null;
  }

  if (account.assetQuantity < 0) {
    // Where the margin, after funding, has shrunk to the maintenance margin.
    return (account.averageEntryPrice + account.isolatedMargin / -account.assetQuantity) /
      (1 + MINIMUM_MAINTENANCE_MARGIN_RATE);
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

/** Closes the position, or part of it, at expectedPrice, made worse by slippage and the fee. */
function closePosition(
  next: PaperAccountState,
  trades: PaperTradeDraft[],
  candle: Candle,
  expectedPrice: number,
  reason: string,
  risk: PaperRiskConfig,
  quantity = Math.abs(next.assetQuantity),
) {
  if (next.assetQuantity === 0 || next.averageEntryPrice === null) {
    return;
  }

  const isLong = next.assetQuantity > 0;
  const executionPrice =
    expectedPrice * (isLong ? 1 - next.slippageRate : 1 + next.slippageRate);
  const closedQuantity = isLong ? quantity : -quantity;
  const fee = executionPrice * quantity * next.feeRate;
  const grossPnl = (executionPrice - next.averageEntryPrice) * closedQuantity;

  if (next.marketType === "SPOT") {
    next.cash += executionPrice * quantity - fee;
  } else {
    next.cash += next.isolatedMargin + grossPnl - fee;
    next.isolatedMargin = 0;
  }

  const realizedPnl = grossPnl - fee;
  next.realizedPnl += realizedPnl;
  recordTrade(trades, next.id, candle, isLong ? "SELL" : "BUY", executionPrice, quantity, fee, 0, realizedPnl, reason);
  next.assetQuantity -= closedQuantity;
  if (next.assetQuantity === 0) {
    next.averageEntryPrice = null;
    next.stopLossPrice = null;
  }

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

function validateTarget({ exposure, tolerance }: PositionTarget, marketType: string): void {
  if (marketType !== "SPOT") {
    throw new Error("Target positions are supported on Spot only");
  }
  if (!(exposure >= 0 && exposure <= 1) || !(tolerance >= 0 && tolerance < 1)) {
    throw new Error("Invalid target position");
  }
}

/** Whether the position, marked at the close, is too far from the target to leave as it is. */
function needsResize(account: PaperAccountState, price: number, target: PositionTarget): boolean {
  const held = account.assetQuantity * price;
  const wanted = target.exposure * markEquity(account, price);
  return Math.abs(held - wanted) > target.tolerance * wanted;
}

/**
 * Buys or sells the difference to the target at the open. Order rules may skip a
 * change of size, but never a full exit.
 */
function moveToExposure(
  next: PaperAccountState,
  trades: PaperTradeDraft[],
  candle: Candle,
  exposure: number,
  reason: string,
  risk: PaperRiskConfig,
  rules: SymbolRules | null,
): EntryRejection | null {
  if (exposure === 0) {
    closePosition(next, trades, candle, candle.open, reason, risk);
    return null;
  }

  const equity = markEquity(next, candle.open);
  const change = (exposure * equity) / candle.open - next.assetQuantity;
  const executionPrice = candle.open * (1 + next.slippageRate);
  let quantity =
    change > 0
      ? Math.min(change, next.cash / (executionPrice * (1 + next.feeRate)))
      : -change;
  if (change > 0) {
    const { currentDrawdownRatio, dailyLossRatio } = calculatePaperRiskMetrics({
      equity,
      peakEquity: next.peakEquity,
      dailyStartingEquity: next.dailyStartingEquity,
      maxDrawdownLocked: next.maxDrawdownLocked,
    });
    if (
      next.maxDrawdownLocked ||
      currentDrawdownRatio >= risk.maxDrawdown ||
      dailyLossRatio >= risk.maxDailyLoss
    ) {
      return null;
    }
  }
  if (rules && quantity > 0) {
    const fitted = fitEntryQuantity(quantity, candle.open, rules);
    if (fitted.rejection) {
      return fitted.rejection;
    }
    quantity = fitted.quantity;
  }
  if (!(quantity > 0)) {
    return null;
  }
  if (change < 0) {
    closePosition(next, trades, candle, candle.open, reason, risk, quantity);
    return null;
  }

  const notional = executionPrice * quantity;
  const fee = notional * next.feeRate;
  const total = next.assetQuantity + quantity;
  next.cash -= notional + fee;
  next.averageEntryPrice =
    ((next.averageEntryPrice ?? 0) * next.assetQuantity + notional) / total;
  next.assetQuantity = total;
  next.realizedPnl -= fee;
  recordTrade(trades, next.id, candle, "BUY", executionPrice, quantity, fee, 0, -fee, reason);
  return null;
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
  /** From the previous candle's result, for strategies that count candles. */
  previousTiming: TradeTiming = {},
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
  // Rounding goes away from the entry: down for a long, up for a short.
  const roundStop = next.pendingAction === "SELL" ? ceilToStep : floorToStep;
  const entryStopLoss =
    next.pendingStopLoss !== null && rules
      ? roundStop(next.pendingStopLoss, rules.tickSize)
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
    next.assetQuantity !== 0 &&
    (fundingRate !== undefined || isFundingTime(candle.openTime))
  ) {
    if (fundingRate === undefined || !Number.isFinite(fundingRate)) {
      throw new Error("A valid Binance funding rate is required");
    }

    // With a positive rate, longs pay and shorts receive.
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
      Math.abs(next.assetQuantity),
      0,
      fundingAmount,
      fundingAmount,
      `Binance funding rate ${fundingRate}`
    );
  }

  const openingLiquidationPrice = liquidationPrice(next);
  const openingRiskReason =
    next.assetQuantity !== 0
      ? getRiskLimitReason(next, candle.open, risk)
      : null;

  if (
    next.assetQuantity < 0 &&
    openingLiquidationPrice !== null &&
    candle.open >= openingLiquidationPrice
  ) {
    // A price can more than double, but isolated margin caps a short's loss.
    closePosition(next, trades, candle, openingLiquidationPrice, LIQUIDATION_REASON, risk);
  } else if (openingRiskReason !== null) {
    closePosition(next, trades, candle, candle.open, openingRiskReason, risk);
  } else if (allowStrategyActions && next.pendingExposure !== undefined) {
    rejectedEntry = moveToExposure(
      next,
      trades,
      candle,
      next.pendingExposure,
      next.pendingReason ?? "Target position",
      risk,
      rules,
    );
  } else if (
    allowStrategyActions &&
    ((next.pendingAction === "SELL" && next.assetQuantity > 0) ||
      (next.pendingAction === "BUY" && next.assetQuantity < 0))
  ) {
    closePosition(next, trades, candle, candle.open, next.pendingReason ?? "Strategy exit", risk);
  } else if (
    next.pendingAction !== null &&
    (next.pendingAction === "BUY" || next.marketType === "USD_M_FUTURES") &&
    allowStrategyActions &&
    next.assetQuantity === 0 &&
    !next.maxDrawdownLocked &&
    entryStopLoss !== null &&
    entryStopLoss > 0 &&
    (next.pendingAction === "BUY"
      ? entryStopLoss < candle.open
      : entryStopLoss > candle.open)
  ) {
    const side = next.pendingAction === "BUY" ? 1 : -1;
    const executionPrice = candle.open * (1 + side * next.slippageRate);
    const stopExecutionPrice =
      entryStopLoss * (1 - side * next.slippageRate);
    const riskPerUnit =
      side * (executionPrice - stopExecutionPrice) +
      (executionPrice + stopExecutionPrice) * next.feeRate;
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

        next.assetQuantity = side * quantity;
        next.averageEntryPrice = executionPrice;
        next.stopLossPrice = entryStopLoss;
        next.realizedPnl -= fee;
        recordTrade(
          trades,
          next.id,
          candle,
          next.pendingAction,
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
  delete next.pendingExposure;

  const postCostRiskReason =
    next.assetQuantity !== 0
      ? getRiskLimitReason(next, candle.open, risk)
      : null;
  if (postCostRiskReason !== null) {
    closePosition(next, trades, candle, candle.open, postCostRiskReason, risk);
  }

  if (next.assetQuantity !== 0) {
    next.peakEquity = Math.max(
      next.peakEquity,
      markEquity(next, next.assetQuantity > 0 ? candle.high : candle.low)
    );
  }

  const intrabarExit = findIntrabarExit(next, candle, risk);
  if (intrabarExit !== null) {
    closePosition(next, trades, candle, intrabarExit.referencePrice, intrabarExit.reason, risk);
  }

  const timing = updateTiming(previousTiming, account.assetQuantity, next.assetQuantity, trades, candle);
  const signal = allowStrategyActions
    ? strategy.analyze(
        selectStrategyHistory(strategy, history),
        getPositionSide(next.assetQuantity),
        timing,
      )
    : { action: "HOLD" as const, reason: "Account paused" };
  if (signal.target) {
    validateTarget(signal.target, next.marketType);
    if (needsResize(next, candle.close, signal.target)) {
      next.pendingExposure = signal.target.exposure;
      next.pendingReason = signal.reason;
      next.pendingSignalOpenTime = candle.openTime;
    }
  } else if (signal.action !== "HOLD") {
    const canOpenShort =
      next.marketType === "USD_M_FUTURES" &&
      next.assetQuantity === 0 &&
      signal.stopLoss !== undefined;
    // A SELL that neither closes a long nor opens a short is not actionable.
    if (signal.action === "BUY" || next.assetQuantity > 0 || canOpenShort) {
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
  timing,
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

  closePosition(next, trades, candle, price, reason, risk);

  next.pendingAction = null;
  next.pendingReason = null;
  next.pendingStopLoss = null;
  next.pendingSignalOpenTime = null;
  delete next.pendingExposure;
  next.lastMarkPrice = price;
  next.equity = markEquity(next, price);

  const { id: _id, ...accountSnapshot } = next;
  return {
    account: accountSnapshot,
    trades,
    decision: { action: "HOLD", reason, stopLoss: null },
    rejectedEntry: null,
    timing: { lastExitTime: candle.openTime },
  };
}
