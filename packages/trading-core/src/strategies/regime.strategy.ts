/**
 * What: Builds the single-coin strategies of study 6: regime trend, band fade, squeeze
 * breakout, and RSI(2) pullback.
 * Why: docs/strategy-research.md fixes their rules. None is registered for accounts: the
 * higher timeframe and the trade times are not available there.
 */
import type {
  Candle,
  PositionSide,
  Strategy,
  TradeTiming,
  TradingSignal,
} from "../backtesting/backtest.types.js";
import { calculateADX } from "../indicators/adx.js";
import { calculateCandleATR } from "../indicators/atr.js";
import { calculateBollingerBands, type BollingerBand } from "../indicators/bollinger-bands.js";
import { calculateMACD } from "../indicators/macd.js";
import { calculateEMA } from "../indicators/moving-averages.js";
import { calculateRSI } from "../indicators/rsi.js";
import {
  classifyRegime,
  REGIME_ADX_PERIOD,
  REGIME_ADX_THRESHOLD,
  type HigherTrendLookup,
} from "../market/market-regime.js";
import { HOLD } from "./entry-signals.js";

const ATR_PERIOD = 14;
/** Lets Wilder's averages forget their starting value. */
const WILDER_HISTORY = 200;

const last = <T>(values: T[], back = 0): T => values[values.length - 1 - back];
const closesOf = (candles: Candle[]) => candles.map(({ close }) => close);
const atrOf = (candles: Candle[]) => last(calculateCandleATR(candles, ATR_PERIOD));

function enter(candles: Candle[], side: 1 | -1, atrMultiplier: number, reason: string): TradingSignal {
  const stopLoss = last(candles).close - side * atrMultiplier * atrOf(candles);
  return stopLoss > 0 ? { action: side === 1 ? "BUY" : "SELL", reason, stopLoss } : HOLD;
}

const leave = (position: PositionSide, reason: string): TradingSignal => ({
  action: position === "LONG" ? "SELL" : "BUY",
  reason,
});

/** Index of the candle whose open filled the entry. */
function findEntryIndex(candles: Candle[], timing: TradeTiming | undefined): number {
  const entryTime = timing?.entryTime?.getTime();
  if (entryTime === undefined) {
    throw new Error("This strategy needs the time of the entry");
  }
  const index = candles.findIndex(({ openTime }) => openTime.getTime() >= entryTime);
  if (index < 1) {
    throw new Error("The entry is outside the strategy's history");
  }
  return index;
}

function candlesSince(candles: Candle[], time: Date | undefined): number {
  return time ? candles.filter(({ openTime }) => openTime > time).length : Infinity;
}

const needHistory = (minimumCandles: number): TradingSignal => ({
  action: "HOLD",
  reason: `Need at least ${minimumCandles} candles`,
});

const median = (values: number[]) => {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = sorted.length / 2;
  return Number.isInteger(middle) ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[Math.floor(middle)];
};

export interface RegimeTrendSettings {
  fast: number;
  slow: number;
  rsi: number;
  adxThreshold: number;
}
export const REGIME_TREND: RegimeTrendSettings = {
  fast: 25,
  slow: 100,
  rsi: 14,
  adxThreshold: REGIME_ADX_THRESHOLD,
};

/** Strategy 1. The averages crossed one candle ago and are still crossed, in a trending market. */
export function createRegimeTrendStrategy(
  higher: HigherTrendLookup,
  { fast, slow, rsi, adxThreshold }: RegimeTrendSettings = REGIME_TREND,
): Strategy {
  const lookbackCandles = slow * 5;
  return {
    name: `Regime trend ${fast}/${slow}`,
    minimumCandles: lookbackCandles,
    lookbackCandles,
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      if (candles.length < lookbackCandles) {
        return needHistory(lookbackCandles);
      }
      const closes = closesOf(candles);
      const fastValues = calculateEMA(closes, fast);
      const slowValues = calculateEMA(closes, slow);
      const gap = (back: number) => last(fastValues, back) - last(slowValues, back);
      if (position !== "FLAT") {
        const side = position === "LONG" ? 1 : -1;
        return side * gap(0) < 0 ? leave(position, "The averages crossed back") : HOLD;
      }

      const side = gap(0) > 0 && gap(1) > 0 && gap(2) <= 0 ? 1 : gap(0) < 0 && gap(1) < 0 && gap(2) >= 0 ? -1 : 0;
      const trend = side === 0 ? null : higher(last(candles).closeTime);
      if (side === 0 || trend === null) {
        return HOLD;
      }
      const regime = classifyRegime(
        last(calculateADX(candles.slice(-WILDER_HISTORY), REGIME_ADX_PERIOD)),
        trend.slope,
        adxThreshold,
      );
      const strength = calculateRSI(closes.slice(-WILDER_HISTORY), rsi);
      const ranges = calculateCandleATR(candles, ATR_PERIOD);
      const confirmed =
        regime === (side === 1 ? "TRENDING_UP" : "TRENDING_DOWN") &&
        side * (last(strength) - 50) > 5 &&
        side * (last(strength) - last(strength, 3)) > 0 &&
        last(ranges) > 0.5 * median(ranges.slice(-20));
      return confirmed ? enter(candles, side, 1.75, "Confirmed cross in a trending market") : HOLD;
    },
  };
}

export interface BandFadeSettings {
  band: number;
  macd: [fast: number, slow: number, signal: number];
  adxThreshold: number;
  /** How many candles in a row the MACD histogram must have turned back. */
  turningCandles: 1 | 2;
}
export const BAND_FADE: BandFadeSettings = {
  band: 20,
  macd: [12, 26, 9],
  adxThreshold: REGIME_ADX_THRESHOLD,
  turningCandles: 2,
};
const FADE_COOLDOWN = 5;
const FADE_MIN_CANDLES = 2;
const FADE_MAX_CANDLES = 20;

/** Strategy 2. A close far outside the bands came back inside, in a ranging market. */
export function createBandFadeStrategy(
  higher: HigherTrendLookup,
  { band, macd, adxThreshold, turningCandles }: BandFadeSettings = BAND_FADE,
): Strategy {
  const lookbackCandles = Math.max(WILDER_HISTORY, macd[1] * 8);
  return {
    name: `Band fade ${band}${turningCandles === 1 ? " (one turn)" : ""}`,
    minimumCandles: lookbackCandles,
    lookbackCandles,
    analyze(candles: Candle[], position: PositionSide = "FLAT", timing?: TradeTiming): TradingSignal {
      if (candles.length < lookbackCandles) {
        return needHistory(lookbackCandles);
      }
      const closes = closesOf(candles);
      const [before, now] = calculateBollingerBands(closes.slice(-band - 1), band, 2);
      const { close } = last(candles);

      if (position !== "FLAT") {
        const side = position === "LONG" ? 1 : -1;
        const entryIndex = findEntryIndex(candles, timing);
        const signalCandle = candles[entryIndex - 1];
        const held = candles.length - entryIndex;
        const edge = side === 1 ? now.lower : now.upper;
        const failed =
          (side === 1 ? signalCandle.low : signalCandle.high) - side * 0.5 * atrOf(candles.slice(0, entryIndex));
        if (side * (close - edge) < 0 && side * (close - failed) < 0) {
          return leave(position, "The return to the band failed");
        }
        if (held >= FADE_MIN_CANDLES && side * (close - now.middle) >= 0) {
          return leave(position, "Reached the middle band");
        }
        return held >= FADE_MAX_CANDLES ? leave(position, "Time limit") : HOLD;
      }

      const score = (2 * (last(closes, 1) - before.middle)) / (before.upper - before.middle);
      const side = score < -2.5 && close > now.lower ? 1 : score > 2.5 && close < now.upper ? -1 : 0;
      const trend = side === 0 ? null : higher(last(candles).closeTime);
      if (side === 0 || trend === null || candlesSince(candles, timing?.lastExitTime) < FADE_COOLDOWN) {
        return HOLD;
      }
      const { histogram } = calculateMACD(closes, ...macd);
      const turning =
        side * (last(histogram) - last(histogram, 1)) > 0 &&
        (turningCandles === 1 || side * (last(histogram, 1) - last(histogram, 2)) > 0);
      const distance = side * (now.middle - close);
      const regime = classifyRegime(last(calculateADX(candles, REGIME_ADX_PERIOD)), trend.slope, adxThreshold);
      return regime === "RANGING" && turning && distance > 0 && distance <= 2.5 * atrOf(candles)
        ? enter(candles, side, 1, "Returned inside the band in a ranging market")
        : HOLD;
    },
  };
}

export interface SqueezeSettings {
  band: number;
  rank: number;
  adxThreshold: number;
}
export const SQUEEZE: SqueezeSettings = { band: 20, rank: 100, adxThreshold: REGIME_ADX_THRESHOLD };

const bandwidth = ({ upper, middle, lower }: BollingerBand) => (upper - lower) / middle;

/** Share (0 to 100) of the last `period` bandwidths that are below the one `back` candles ago. */
function bandwidthRank(closes: number[], band: number, period: number, back: 0 | 1): number {
  const widths = calculateBollingerBands(closes.slice(-(band + period - 1 + back)), band, 2)
    .slice(0, period)
    .map(bandwidth);
  const current = last(widths);
  return (100 * widths.filter((width) => width < current).length) / period;
}

/** Strategy 4. The price leaves unusually narrow bands in the direction of the longer trend. */
export function createSqueezeStrategy(
  higher: HigherTrendLookup,
  { band, rank, adxThreshold }: SqueezeSettings = SQUEEZE,
): Strategy {
  const lookbackCandles = Math.max(WILDER_HISTORY, band + rank);
  return {
    name: `Squeeze breakout ${band}/${rank}`,
    minimumCandles: lookbackCandles,
    lookbackCandles,
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      if (candles.length < lookbackCandles) {
        return needHistory(lookbackCandles);
      }
      const closes = closesOf(candles);
      const trend = higher(last(candles).closeTime);
      const regime = trend && classifyRegime(trend.adx, trend.slope, adxThreshold);
      if (position !== "FLAT") {
        if (regime === (position === "LONG" ? "TRENDING_DOWN" : "TRENDING_UP")) {
          return leave(position, "The longer trend reversed");
        }
        return bandwidthRank(closes, band, rank, 0) > 80 ? leave(position, "Volatility has expanded") : HOLD;
      }

      const { close } = last(candles);
      const now = last(calculateBollingerBands(closes.slice(-band), band, 2));
      const side = regime === "TRENDING_UP" && close > now.upper ? 1 : regime === "TRENDING_DOWN" && close < now.lower ? -1 : 0;
      return side !== 0 && bandwidthRank(closes, band, rank, 1) < 20
        ? enter(candles, side, 1.5, "Left a squeeze with the longer trend")
        : HOLD;
    },
  };
}

export interface RsiPullbackSettings {
  trend: number;
  entry: number;
  /** Distance of the stop. Give the account a risk that grows with it to keep the same size. */
  stopAtr: number;
}
export const RSI_PULLBACK: RsiPullbackSettings = { trend: 200, entry: 5, stopAtr: 2 };
const PULLBACK_MAX_CANDLES = 5;

/** Strategy 5. Buys a sharp fall while the price is above its long average. Long only. */
export function createRsiPullbackStrategy({
  trend,
  entry,
  stopAtr,
}: RsiPullbackSettings = RSI_PULLBACK): Strategy {
  const lookbackCandles = Math.max(WILDER_HISTORY, trend);
  return {
    name: `RSI(2) pullback, stop ${stopAtr} ATR`,
    minimumCandles: lookbackCandles,
    lookbackCandles,
    analyze(candles: Candle[], position: PositionSide = "FLAT", timing?: TradeTiming): TradingSignal {
      if (candles.length < lookbackCandles) {
        return needHistory(lookbackCandles);
      }
      const closes = closesOf(candles);
      const strength = last(calculateRSI(closes.slice(-50), 2));
      if (position !== "FLAT") {
        if (strength > 70) {
          return leave(position, "RSI(2) rose above 70");
        }
        return candles.length - findEntryIndex(candles, timing) >= PULLBACK_MAX_CANDLES
          ? leave(position, "Time limit")
          : HOLD;
      }
      const average = closes.slice(-trend).reduce((sum, close) => sum + close, 0) / trend;
      return strength < entry && last(closes) > average
        ? enter(candles, 1, stopAtr, "Sharp fall above the long average")
        : HOLD;
    },
  };
}
