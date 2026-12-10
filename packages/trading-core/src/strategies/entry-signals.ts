/**
 * What: Builds entry signals with a stop loss a number of ATRs away.
 * Why: Every studied strategy places its stop the same way.
 */
import type { Candle, TradingSignal } from "../backtesting/backtest.types.js";
import { calculateCandleATR } from "../indicators/atr.js";

export const ATR_PERIOD = 20;
/** Lets ATR 20 forget its starting value. */
export const ATR_LOOKBACK_CANDLES = 200;

export const HOLD: TradingSignal = { action: "HOLD", reason: "No entry or exit condition met" };

export function openLong(candles: Candle[], atrMultiplier: number, reason: string): TradingSignal {
  const stopLoss =
    candles[candles.length - 1].close - atrMultiplier * calculateCandleATR(candles, ATR_PERIOD).at(-1)!;
  return stopLoss > 0 ? { action: "BUY", reason, stopLoss } : HOLD;
}

export function openShort(candles: Candle[], atrMultiplier: number, reason: string): TradingSignal {
  return {
    action: "SELL",
    reason,
    stopLoss:
      candles[candles.length - 1].close + atrMultiplier * calculateCandleATR(candles, ATR_PERIOD).at(-1)!,
  };
}
