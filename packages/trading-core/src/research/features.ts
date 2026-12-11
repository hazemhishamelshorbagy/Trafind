/**
 * What: The named market features a generated strategy may use, and their values at one candle.
 * Why: Discovery engine stage A. A generated StrategySpec can only name these, so no generated
 * text ever becomes code. Each value uses only candles up to the one it is taken at, and the
 * caller always passes the same fixed window, so a backtest and a paper account agree.
 */
import type { Candle } from "../backtesting/backtest.types.js";
import { calculateCandleATR } from "../indicators/atr.js";
import { calculateEMA } from "../indicators/moving-averages.js";
import { calculateRSI } from "../indicators/rsi.js";
import { calculateHistoricalVolatility } from "../indicators/volatility.js";

export type Feature =
  /** The candle's close. */
  | { f: "close" }
  /** Close against the close `candles` candles of this length earlier, minus 1; none if that candle is missing. */
  | { f: "return"; candles: number }
  | { f: "ema"; period: number }
  | { f: "rsi"; period: number }
  | { f: "atr"; period: number }
  /** Standard deviation of the last `candles` simple returns. */
  | { f: "volatility"; candles: number };

/** Feature names the proposal lists for later stages; refused until their data is wired. */
export const LATER_FEATURES = ["funding_mean", "oi_change", "rank", "basis", "zscore"] as const;

/** Candles a feature needs, counting the one it is taken at. */
export function featureHistory(feature: Feature): number {
  switch (feature.f) {
    case "close":
      return 1;
    case "return":
      return feature.candles + 1;
    case "ema":
      return feature.period;
    case "rsi":
    case "atr":
      return feature.period + 1;
    case "volatility":
      return feature.candles + 1;
  }
}

/**
 * The feature at `candles[index]`, from `candles[0..index]` only; undefined when the history is
 * too short or, for a return, the earlier candle is missing. `durationMs` is the candles' length.
 */
export function featureValue(feature: Feature, candles: readonly Candle[], index: number, durationMs: number): number | undefined {
  if (index < 0 || index >= candles.length || index + 1 < featureHistory(feature)) {
    return undefined;
  }
  const upTo = candles.slice(0, index + 1);
  const closes = upTo.map(({ close }) => close);
  switch (feature.f) {
    case "close":
      return closes[index];
    case "return": {
      const wanted = candles[index].closeTime.getTime() - feature.candles * durationMs;
      // Usually exactly `candles` places back; a gap moves it, so look by time.
      let earlier: Candle | undefined = candles[index - feature.candles];
      if (earlier?.closeTime.getTime() !== wanted) {
        earlier = upTo.find(({ closeTime }) => closeTime.getTime() === wanted);
      }
      return earlier && earlier.close > 0 ? closes[index] / earlier.close - 1 : undefined;
    }
    case "ema":
      return calculateEMA(closes, feature.period).at(-1);
    case "rsi":
      return calculateRSI(closes, feature.period).at(-1);
    case "atr":
      return calculateCandleATR(upTo, feature.period).at(-1);
    case "volatility":
      return calculateHistoricalVolatility(closes.slice(-(feature.candles + 1)));
  }
}
