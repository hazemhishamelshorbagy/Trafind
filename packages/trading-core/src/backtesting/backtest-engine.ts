/**
 * What: Runs a strategy over historical candles.
 * Why: The backtest replays the paper-trading engine candle by candle instead
 * of reimplementing fills, sizing, and risk exits, so a backtest and a paper
 * account fed the same candles produce the same trades.
 */
import type { Candle, Strategy } from "./backtest.types.js";
import type { BacktestConfig } from "./backtest.config.js";
import type { ClosedTrade, EquityPoint, ExitReason } from "./performance.types.js";
import { analyzePerformance } from "./performance-analyzer.js";
import {
  closePaperPosition,
  createPaperAccountState,
  LIQUIDATION_REASON,
  processPaperCandle,
  selectStrategyHistory,
  STOP_LOSS_REASON,
  validatePaperRiskConfig,
  type PaperAccountState,
  type PaperRiskConfig,
  type PaperTradeDraft,
} from "../paper/paper-trading.engine.js";
import {
  DAILY_LOSS_LIMIT_REASON,
  MAX_DRAWDOWN_LIMIT_REASON,
} from "../paper/risk-metrics.js";
import type { SymbolRules } from "../paper/symbol-rules.js";

const BACKTEST_ACCOUNT_ID = "backtest";
export const END_OF_BACKTEST_REASON = "End of backtest";

interface BacktestEngineInput {
  candles: Candle[];
  strategy: Strategy;
  config: BacktestConfig;
  /**
   * Leading candles used only as indicator history. Trading, the equity curve,
   * and totalCandles start after them.
   */
  warmupCandles?: number;
  /** Exchange order rules for entries; omit to size without rounding. */
  rules?: SymbolRules | null;
}

export interface BacktestPortfolio {
  cash: number;
  assetQuantity: number;
  equity: number;
  unrealizedPnL: number;
  averageEntryPrice: number;
  realizedPnL: number;
}

export interface BacktestResult {
  strategyName: string;
  totalCandles: number;
  finalPortfolio: BacktestPortfolio;
  trades: ClosedTrade[];
  equityCurve: EquityPoint[];
  performance: ReturnType<typeof analyzePerformance>;
  /** Raw engine fills, identical in shape to persisted paper trades. */
  fills: PaperTradeDraft[];
  /** Entries skipped because the exchange's order rules would refuse them. */
  rejectedEntries: number;
  /** When the drawdown limit ended trading for the rest of the test, or null. */
  riskLockedAt: Date | null;
}

export function backtestRiskConfig(config: BacktestConfig): PaperRiskConfig {
  if (config.maxOpenPositions !== 1) {
    throw new Error("The trading engine supports exactly one open position");
  }
  const risk = {
    riskPerTrade: config.riskPerTrade,
    maxDailyLoss: config.maxDailyLoss,
    maxDrawdown: config.maxDrawdown,
  };
  validatePaperRiskConfig(risk);
  return risk;
}

function toExitReason(reason: string): ExitReason {
  switch (reason) {
    case STOP_LOSS_REASON:
      return "STOP_LOSS";
    case DAILY_LOSS_LIMIT_REASON:
      return "DAILY_LOSS_LIMIT";
    case MAX_DRAWDOWN_LIMIT_REASON:
      return "MAX_DRAWDOWN_LIMIT";
    case LIQUIDATION_REASON:
      return "LIQUIDATION";
    case END_OF_BACKTEST_REASON:
      return "END_OF_BACKTEST";
    default:
      return "STRATEGY_EXIT";
  }
}

/**
 * Pairs each BUY fill with the SELL that closes it. Exit time is the open
 * time of the candle where the exit happened, or the last candle's close time
 * for the end-of-backtest close.
 */
function toClosedTrades(fills: PaperTradeDraft[], lastCandle: Candle): ClosedTrade[] {
  const closed: ClosedTrade[] = [];
  let entry: PaperTradeDraft | null = null;

  for (const fill of fills) {
    if (fill.action === "BUY") {
      if (entry) {
        throw new Error("Engine opened a second position while one was open");
      }
      entry = fill;
    } else if (fill.action === "SELL") {
      if (!entry) {
        throw new Error("Engine closed a position that was never opened");
      }
      const exitReason = toExitReason(fill.reason);
      closed.push({
        entryPrice: entry.executionPrice,
        exitPrice: fill.executionPrice,
        quantity: fill.quantity,
        // BUY realizedPnl is -entryFee; SELL realizedPnl is gross PnL - exitFee.
        pnl: entry.realizedPnl + fill.realizedPnl,
        entryTime: entry.candleOpenTime,
        exitTime: exitReason === "END_OF_BACKTEST" ? lastCandle.closeTime : fill.candleOpenTime,
        exitReason,
      });
      entry = null;
    }
  }

  return closed;
}

function toPortfolio(state: PaperAccountState, markPrice: number): BacktestPortfolio {
  const unrealizedPnL =
    state.assetQuantity > 0 && state.averageEntryPrice !== null
      ? (markPrice - state.averageEntryPrice) * state.assetQuantity
      : 0;
  return {
    cash: state.cash,
    assetQuantity: state.assetQuantity,
    equity: state.equity,
    unrealizedPnL,
    averageEntryPrice: state.averageEntryPrice ?? 0,
    realizedPnL: state.realizedPnl,
  };
}

export function runBacktestEngine({
  candles,
  strategy,
  config,
  warmupCandles = 0,
  rules = null,
}: BacktestEngineInput): BacktestResult {
  if (!Number.isInteger(warmupCandles) || warmupCandles < 0) {
    throw new Error("warmupCandles must be a non-negative integer");
  }
  if (candles.length - warmupCandles < 2) {
    throw new Error("At least two candles are required");
  }

  const risk = backtestRiskConfig(config);

  // Backtests are Spot-only until funding history is available to replay.
  let state = createPaperAccountState({
    id: BACKTEST_ACCOUNT_ID,
    marketType: "SPOT",
    initialCapital: config.initialCapital,
    feeRate: config.feeRate,
    slippageRate: config.slippageRate,
    startTime: candles[warmupCandles].openTime,
  });

  const equityCurve: EquityPoint[] = [
    { time: candles[warmupCandles].openTime, equity: config.initialCapital },
  ];
  const fills: PaperTradeDraft[] = [];
  let rejectedEntries = 0;
  let riskLockedAt: Date | null = null;

  for (let i = warmupCandles; i < candles.length; i++) {
    const candle = candles[i];
    const result = processPaperCandle(
      state,
      selectStrategyHistory(strategy, candles, i),
      candle,
      strategy,
      undefined,
      true,
      risk,
      rules,
    );

    state = { ...result.account, id: BACKTEST_ACCOUNT_ID, lastProcessedOpenTime: candle.openTime };
    fills.push(...result.trades);
    if (result.rejectedEntry) {
      rejectedEntries++;
    }
    if (state.maxDrawdownLocked) {
      riskLockedAt ??= candle.openTime;
    }
    equityCurve.push({ time: candle.closeTime, equity: state.equity });
  }

  // Close any remaining position at the final candle's close.
  const lastCandle = candles[candles.length - 1];
  if (state.assetQuantity > 0) {
    const result = closePaperPosition(state, lastCandle, lastCandle.close, END_OF_BACKTEST_REASON, risk);
    state = { ...result.account, id: BACKTEST_ACCOUNT_ID };
    fills.push(...result.trades);
    equityCurve[equityCurve.length - 1].equity = state.equity;
  }

  const trades = toClosedTrades(fills, lastCandle);

  return {
    strategyName: strategy.name,
    totalCandles: candles.length - warmupCandles,
    finalPortfolio: toPortfolio(state, lastCandle.close),
    trades,
    equityCurve,
    performance: analyzePerformance({
      initialCapital: config.initialCapital,
      finalEquity: state.equity,
      trades,
      equityCurve,
    }),
    fills,
    rejectedEntries,
    riskLockedAt,
  };
}
