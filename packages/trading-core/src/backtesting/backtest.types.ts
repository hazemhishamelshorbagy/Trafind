export type TradingAction = "BUY" | "SELL" | "HOLD";

export type PositionSide = "LONG" | "SHORT" | "FLAT";

/**
 * BUY closes a short, or opens a long when there is no position. SELL closes a
 * long, or opens a short on Futures. Only a signal with a stopLoss can open a
 * position, and one signal never does both.
 */
export interface TradingSignal {
  action: TradingAction;
  reason: string;
  stopLoss?: number;
  /** Spot only, with action HOLD: asks for a position size instead of a whole entry or exit. */
  target?: PositionTarget;
}

/** A long position as a share of equity, reached at the next candle's open. */
export interface PositionTarget {
  /** From 0 (no position) to 1 (all equity). */
  exposure: number;
  /** Trade only if the position differs from the target by more than this share of it. */
  tolerance: number;
}

export interface Candle {
  openTime: Date;
  closeTime: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Open times of the candles where the position was opened, and where the last one was closed. */
export interface TradeTiming {
  entryTime?: Date;
  lastExitTime?: Date;
}

export interface Strategy {
  name: string;
  minimumCandles: number;
  /**
   * How many of the latest candles analyze() receives. Smoothed indicators
   * depend on where their history starts, so a fixed window is what makes a
   * backtest and a paper account produce the same signal. Without it the
   * strategy receives all the history the caller has.
   */
  lookbackCandles?: number;
  /**
   * `position` is what the account holds once the last candle has closed. Paper accounts
   * do not store `timing`, so a strategy that needs it can't be registered for them yet.
   */
  analyze(candles: Candle[], position?: PositionSide, timing?: TradeTiming): TradingSignal;
}
