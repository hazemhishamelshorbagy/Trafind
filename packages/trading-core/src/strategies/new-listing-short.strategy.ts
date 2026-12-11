/**
 * What: Forward test 1, idea B: sell a new Futures contract after its first full day and
 * hold the short for 90 days, with a distant emergency stop and no re-entry.
 * Why: Measurement 1 found most new contracts fell by half within 180 days. Each contract
 * has its own account on hourly candles, so the shared engine does every fill and funding.
 */
import type { Candle, PositionSide, Strategy, TradingSignal } from "../backtesting/backtest.types.js";
import { HOLD } from "./entry-signals.js";

const DAY_MS = 86_400_000;

export interface NewListingShortSettings {
  holdDays: number;
  /** The stop above the close before entry, as a share of it. Below 1, where a 1x short is liquidated. */
  stopShare: number;
  /** Positions open at once across the portfolio. */
  maxOpen: number;
}

export const NEW_LISTING_SHORT: NewListingShortSettings = { holdDays: 90, stopShare: 0.8, maxOpen: 20 };

/** The first hourly open after the contract's first full UTC day. */
export function getNewListingEntry(listedDay: number): number {
  if (listedDay % DAY_MS !== 0) {
    throw new Error("listedDay must be the start of a UTC day");
  }
  return listedDay + 2 * DAY_MS;
}

/** Whether the portfolio may open one more: a later contract is skipped while the limit is full. */
export function mayOpenNewListing(openPositions: number, settings: NewListingShortSettings = NEW_LISTING_SHORT): boolean {
  return openPositions < settings.maxOpen;
}

/**
 * `listedDay` is the start of the contract's first UTC day of trading. It enters only on the
 * one hour before the entry, so a stopped position is never reopened.
 */
export function createNewListingShortStrategy(
  listedDay: number,
  settings: NewListingShortSettings = NEW_LISTING_SHORT,
): Strategy {
  const entry = getNewListingEntry(listedDay);
  const exit = entry + settings.holdDays * DAY_MS;
  return {
    name: "New listing short",
    minimumCandles: 1,
    lookbackCandles: 1,
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      const { close, closeTime } = candles[candles.length - 1];
      const time = closeTime.getTime() + 1;
      if (position === "SHORT" && time >= exit) {
        return { action: "BUY", reason: `Held ${settings.holdDays} days` };
      }
      if (position === "FLAT" && time === entry) {
        return { action: "SELL", reason: "New contract", stopLoss: close * (1 + settings.stopShare) };
      }
      return HOLD;
    },
  };
}
