/**
 * What: Builds strategies that read funding and open interest next to the price.
 * Why: Study 2 of docs/strategy-research.md tests whether they add something. None
 * is registered for accounts, which do not receive this data.
 */
import type { Candle, PositionSide, Strategy, TradingSignal } from "../backtesting/backtest.types.js";
import type { Positioning, PositioningByTime } from "../indicators/futures-positioning.js";
import { calculateEMA } from "../indicators/moving-averages.js";
import { ATR_LOOKBACK_CANDLES, ATR_PERIOD, HOLD, openLong, openShort } from "./entry-signals.js";
import { createBreakoutStrategy } from "./trend-following.strategy.js";

const HOUR_MS = 3_600_000;

const decisionTime = (candles: Candle[]) => candles[candles.length - 1].closeTime.getTime() + 1;

function positioningNow(positioning: PositioningByTime, candles: Candle[]): Positioning {
  return positioning.get(decisionTime(candles)) ?? {};
}

/** Joins the side that few hold, once the price turns its way, until funding is normal. */
export function createFundingFadeStrategy(
  positioning: PositioningByTime,
  emaPeriod: number,
  extremeShare: number,
): Strategy {
  const minimumCandles = Math.max(emaPeriod, ATR_PERIOD) + 1;
  return {
    name: "Funding fade",
    minimumCandles,
    lookbackCandles: Math.max(emaPeriod * 5, ATR_LOOKBACK_CANDLES),
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      if (candles.length < minimumCandles) {
        return { action: "HOLD", reason: `Need at least ${minimumCandles} candles` };
      }
      const { fundingRank } = positioningNow(positioning, candles);
      if (fundingRank === undefined) {
        return HOLD;
      }
      if (position === "LONG") {
        return fundingRank >= 0.5 ? { action: "SELL", reason: "Funding is back to normal" } : HOLD;
      }
      if (position === "SHORT") {
        return fundingRank <= 0.5 ? { action: "BUY", reason: "Funding is back to normal" } : HOLD;
      }

      const closes = candles.map(({ close }) => close);
      const [emaBefore, emaNow] = calculateEMA(closes, emaPeriod).slice(-2);
      const [closeBefore, closeNow] = closes.slice(-2);
      if (fundingRank <= extremeShare && closeBefore <= emaBefore && closeNow > emaNow) {
        return openLong(candles, 3, "Funding is unusually low and the price turned up");
      }
      if (fundingRank >= 1 - extremeShare && closeBefore >= emaBefore && closeNow < emaNow) {
        return openShort(candles, 3, "Funding is unusually high and the price turned down");
      }
      return HOLD;
    },
  };
}

/** A breakout that is followed only while many new contracts are being opened. */
export function createOpenInterestBreakoutStrategy(
  positioning: PositioningByTime,
  entryPeriod: number,
  exitPeriod: number,
  topShare: number,
): Strategy {
  const breakout = createBreakoutStrategy(entryPeriod, exitPeriod);
  return {
    ...breakout,
    name: "Open interest breakout",
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      const signal = breakout.analyze(candles, position);
      if (position !== "FLAT" || signal.action === "HOLD") {
        return signal;
      }
      const { openInterestRank } = positioningNow(positioning, candles);
      return openInterestRank !== undefined && openInterestRank >= 1 - topShare ? signal : HOLD;
    },
  };
}

/** Trades back towards the average after a move that closed many positions. */
export function createFlushReversalStrategy(
  positioning: PositioningByTime,
  emaPeriod: number,
  changeHours: number,
  extremeShare: number,
): Strategy {
  const minimumCandles = Math.max(emaPeriod, ATR_PERIOD) + 1;
  return {
    name: "Flush reversal",
    minimumCandles,
    lookbackCandles: Math.max(emaPeriod * 5, ATR_LOOKBACK_CANDLES),
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      if (candles.length < minimumCandles) {
        return { action: "HOLD", reason: `Need at least ${minimumCandles} candles` };
      }
      const last = candles[candles.length - 1];
      const ema = calculateEMA(candles.map(({ close }) => close), emaPeriod).at(-1)!;
      if (position === "LONG") {
        return last.close > ema ? { action: "SELL", reason: `Closed above EMA ${emaPeriod}` } : HOLD;
      }
      if (position === "SHORT") {
        return last.close < ema ? { action: "BUY", reason: `Closed below EMA ${emaPeriod}` } : HOLD;
      }

      const { openInterestRank } = positioningNow(positioning, candles);
      const earlierTime = decisionTime(candles) - changeHours * HOUR_MS;
      const earlier = candles.filter(({ closeTime }) => closeTime.getTime() < earlierTime).at(-1);
      if (openInterestRank === undefined || openInterestRank > extremeShare || !earlier) {
        return HOLD;
      }
      const previous = candles[candles.length - 2];
      if (last.close < earlier.close && last.close < ema && last.close > previous.high) {
        return openLong(candles, 3, "Positions were flushed out in a fall and the price turned up");
      }
      if (last.close > earlier.close && last.close > ema && last.close < previous.low) {
        return openShort(candles, 3, "Positions were flushed out in a rise and the price turned down");
      }
      return HOLD;
    },
  };
}
