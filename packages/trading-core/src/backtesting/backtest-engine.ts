/**
 * What: Runs a strategy over historical candles.
 * Why: The backtest replays the paper-trading engine candle by candle instead
 * of reimplementing fills, sizing, and risk exits, so a backtest and a paper
 * account fed the same candles produce the same trades.
 */
import type { Candle, Strategy, TradeTiming } from "./backtest.types.js";
import type { BacktestConfig } from "./backtest.config.js";
import type { ClosedTrade, EquityPoint, ExitReason, SideReport } from "./performance.types.js";
import { analyzePerformance, summarizeSide } from "./performance-analyzer.js";
import {
  closePaperPosition,
  createPaperAccountState,
  LIQUIDATION_REASON,
  processPaperCandle,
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
import { selectStrategyStep } from "../paper/signal-candles.js";
import type { SymbolRules } from "../paper/symbol-rules.js";

const BACKTEST_ACCOUNT_ID = "backtest";
export const END_OF_BACKTEST_REASON = "End of backtest";

export interface FuturesReplay {
  /** Rate of every funding event in the tested range, by event time in milliseconds. */
  fundingRates: ReadonlyMap<number, number>;
  /**
   * Candles of one hour or less that cover the tested range without gaps.
   * Needed when the strategy's own candles are longer, because funding is paid
   * inside those. The strategy still decides only when its own candle closes.
   */
  executionCandles?: Candle[];
  /** Runs grids, with this leverage (1 to 3) and fee for resting orders. */
  grid?: { leverage: number; makerFeeRate: number };
}

/** One grid from its start to its end. */
export interface GridRun {
  side: "LONG" | "SHORT";
  lower: number;
  upper: number;
  startedAt: Date;
  endedAt: Date;
  /** The engine's reason, or the end of the backtest. */
  endReason: string;
  /** Equity at the close before the grid started, and at the close of its last candle. */
  equityBefore: number;
  equityAfter: number;
}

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
  /** Replays a 1x isolated USD-M Futures account; omit for Spot. */
  futures?: FuturesReplay;
}

function validateExecutionCandles(execution: Candle[], tested: Candle[]): void {
  const isContinuous = execution.every(
    (candle, index) =>
      index === 0 ||
      candle.openTime.getTime() === execution[index - 1].closeTime.getTime() + 1,
  );
  const closes = new Set(execution.map(({ closeTime }) => closeTime.getTime()));
  if (
    !isContinuous ||
    execution[0]?.openTime.getTime() !== tested[0].openTime.getTime() ||
    execution[execution.length - 1].closeTime.getTime() !==
      tested[tested.length - 1].closeTime.getTime() ||
    !tested.every(({ closeTime }) => closes.has(closeTime.getTime()))
  ) {
    throw new Error("Execution candles must cover the tested range without gaps");
  }
}

function validateFundingTimes(execution: Candle[], fundingRates: ReadonlyMap<number, number>): void {
  const opens = new Set(execution.map(({ openTime }) => openTime.getTime()));
  const start = execution[0].openTime.getTime();
  const end = execution[execution.length - 1].closeTime.getTime();
  for (const time of fundingRates.keys()) {
    if (time >= start && time <= end && !opens.has(time)) {
      throw new Error(`Funding at ${new Date(time).toISOString()} falls inside a candle`);
    }
  }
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
  sides: { long: SideReport; short: SideReport };
  /** Raw engine fills, identical in shape to persisted paper trades. */
  fills: PaperTradeDraft[];
  /** Entries skipped because the exchange's order rules would refuse them. */
  rejectedEntries: number;
  /** When the drawdown limit ended trading for the rest of the test, or null. */
  riskLockedAt: Date | null;
  /** Grid backtests only. */
  grids?: GridRun[];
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

/** Average price after adding a fill; a single fill keeps its exact price. */
function averagePrice(price: number, quantity: number, fill: PaperTradeDraft): number {
  return quantity === 0
    ? fill.executionPrice
    : (price * quantity + fill.executionPrice * fill.quantity) / (quantity + fill.quantity);
}

/**
 * Joins the fills from flat to flat into one trade. A position that was built or
 * reduced in steps gets average prices and the total quantity. Exit time is the
 * open time of the candle where the exit happened, or the last candle's close
 * time for the end-of-backtest close.
 */
function toClosedTrades(fills: PaperTradeDraft[], lastCandle: Candle): ClosedTrade[] {
  const closed: ClosedTrade[] = [];
  let entry: PaperTradeDraft | null = null;
  let held = 0;
  let entered = 0;
  let exited = 0;
  let entryPrice = 0;
  let exitPrice = 0;
  let funding = 0;
  let realized = 0;

  for (const fill of fills) {
    if (fill.action === "FUNDING") {
      funding += fill.fundingAmount;
      continue;
    }
    if (!entry) {
      entry = fill;
      held = entered = exited = funding = realized = 0;
    }
    if (fill.action === entry.action) {
      entryPrice = averagePrice(entryPrice, entered, fill);
      entered += fill.quantity;
      held += fill.quantity;
      // An entry's realizedPnl is -entryFee; an exit's is gross PnL - exitFee.
      realized += fill.realizedPnl;
      continue;
    }
    exitPrice = averagePrice(exitPrice, exited, fill);
    exited += fill.quantity;
    // The same sums as the engine's, so a full exit leaves exactly zero.
    held -= fill.quantity;
    if (held !== 0) {
      realized += fill.realizedPnl;
      continue;
    }
    const exitReason = toExitReason(fill.reason);
    closed.push({
      side: entry.action === "BUY" ? "LONG" : "SHORT",
      entryPrice,
      exitPrice,
      quantity: entered,
      pnl: realized + funding + fill.realizedPnl,
      funding,
      entryTime: entry.candleOpenTime,
      exitTime: exitReason === "END_OF_BACKTEST" ? lastCandle.closeTime : fill.candleOpenTime,
      exitReason,
    });
    entry = null;
  }

  return closed;
}

function toPortfolio(state: PaperAccountState, markPrice: number): BacktestPortfolio {
  const unrealizedPnL =
    state.assetQuantity !== 0 && state.averageEntryPrice !== null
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
  futures,
}: BacktestEngineInput): BacktestResult {
  if (!Number.isInteger(warmupCandles) || warmupCandles < 0) {
    throw new Error("warmupCandles must be a non-negative integer");
  }
  if (candles.length - warmupCandles < 2) {
    throw new Error("At least two candles are required");
  }

  const risk = backtestRiskConfig(config);

  const tested = candles.slice(warmupCandles);
  const execution = futures?.executionCandles ?? tested;
  if (futures) {
    validateExecutionCandles(execution, tested);
    validateFundingTimes(execution, futures.fundingRates);
  }

  let state = createPaperAccountState({
    id: BACKTEST_ACCOUNT_ID,
    marketType: futures ? "USD_M_FUTURES" : "SPOT",
    initialCapital: config.initialCapital,
    feeRate: config.feeRate,
    slippageRate: config.slippageRate,
    startTime: candles[warmupCandles].openTime,
    ...(futures?.grid ? { leverage: futures.grid.leverage, grid: { makerFeeRate: futures.grid.makerFeeRate } } : {}),
  });

  const equityCurve: EquityPoint[] = [
    { time: candles[warmupCandles].openTime, equity: config.initialCapital },
  ];
  const fills: PaperTradeDraft[] = [];
  let rejectedEntries = 0;
  let riskLockedAt: Date | null = null;

  const grids: GridRun[] = [];
  let running: Omit<GridRun, "endedAt" | "endReason" | "equityAfter"> | null = null;
  let signalIndex = warmupCandles;
  let timing: TradeTiming = {};

  for (const candle of execution) {
    const closesSignalCandle =
      candle.closeTime.getTime() === candles[signalIndex]?.closeTime.getTime();
    const step = selectStrategyStep(strategy, candles, closesSignalCandle ? signalIndex : undefined);
    const result = processPaperCandle(
      state,
      step.history,
      candle,
      step.strategy,
      futures?.fundingRates.get(candle.openTime.getTime()),
      true,
      risk,
      rules,
      timing,
    );
    timing = result.timing;
    if (result.grid?.started) {
      const { side, lower, upper } = result.grid.started;
      running = { side, lower, upper, startedAt: candle.openTime, equityBefore: state.equity };
    }
    if (result.grid?.ended && running) {
      grids.push({ ...running, endedAt: candle.openTime, endReason: result.grid.ended, equityAfter: result.account.equity });
      running = null;
    }
    if (closesSignalCandle) {
      signalIndex++;
    }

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
  const lastCandle = execution[execution.length - 1];
  if (state.assetQuantity !== 0) {
    const result = closePaperPosition(state, lastCandle, lastCandle.close, END_OF_BACKTEST_REASON, risk);
    state = { ...result.account, id: BACKTEST_ACCOUNT_ID };
    fills.push(...result.trades);
    equityCurve[equityCurve.length - 1].equity = state.equity;
  }
  if (running) {
    grids.push({ ...running, endedAt: lastCandle.closeTime, endReason: END_OF_BACKTEST_REASON, equityAfter: state.equity });
  }

  const trades = toClosedTrades(fills, lastCandle);

  return {
    strategyName: strategy.name,
    totalCandles: tested.length,
    finalPortfolio: toPortfolio(state, lastCandle.close),
    trades,
    equityCurve,
    performance: analyzePerformance({
      initialCapital: config.initialCapital,
      finalEquity: state.equity,
      trades,
      equityCurve,
    }),
    sides: { long: summarizeSide(trades, "LONG"), short: summarizeSide(trades, "SHORT") },
    fills,
    rejectedEntries,
    riskLockedAt,
    ...(futures?.grid ? { grids } : {}),
  };
}
