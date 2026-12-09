export type TradingAction = "BUY" | "SELL" | "HOLD";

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
  analyze(candles: Candle[]): TradingSignal;
}