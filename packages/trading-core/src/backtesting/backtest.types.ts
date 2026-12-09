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
  /** `position` is what the account holds once the last candle has closed. */
  analyze(candles: Candle[], position?: PositionSide): TradingSignal;
}
