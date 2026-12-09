/**
 * What: Describes one coin's market: direction, movement, and Futures positioning.
 * Why: People read it in the office. It states what happened and never predicts.
 * Its limits are plain choices, not tested signals, so no strategy may use them
 * before a backtest proves them.
 */
import { calculateReturns } from "../indicators/returns.js";
import { calculateEMA } from "../indicators/moving-averages.js";
import { calculateVolatility } from "../indicators/volatility.js";

const HOUR_MS = 3_600_000;
const DAY = 24;
const FAST_EMA = 50;
const SLOW_EMA = 200;

/** 30 days to know what is normal, plus the last day and its first return. */
export const MARKET_REPORT_CANDLES = 31 * DAY + 1;

export const MARKET_LIMITS = {
  /** 24-hour price change, in percent. */
  bigMove: 8,
  /** 24-hour change in open contracts, in percent. */
  openInterestJump: 10,
  /** Price change that counts as rising or falling next to that jump, in percent. */
  priceWithOpenInterest: 2,
  /** Funding per payment, in percent. The usual rate is 0.01. */
  crowdedFunding: 0.05,
  /** Hourly movement compared with the last 30 days. */
  calm: 0.6,
  volatile: 1.6,
} as const;

export interface MarketReportInput {
  /** Closed 1h candles, oldest first. */
  candles: readonly { openTime: Date; closeTime: Date; close: number }[];
  openInterest: readonly { time: Date; amount: number }[];
  /** The latest funding payment, as a fraction. */
  fundingRate: number | null;
  /** The latest premium index, as a fraction. */
  premium: number | null;
}

export type MarketDirection = "rising" | "falling" | "unclear";
export type MarketMovement = "calm" | "normal" | "volatile";
export type MarketEvent =
  | "big-rise"
  | "big-fall"
  | "new-positions-while-rising"
  | "new-positions-while-falling"
  | "positions-closing"
  | "crowded-buyers"
  | "crowded-sellers"
  | "volatile";

export interface MarketReport {
  /** Close time of the newest candle. */
  asOf: Date;
  price: number;
  changePercent: number;
  direction: MarketDirection;
  movement: MarketMovement;
  /** Null when no value exists exactly 24 hours apart. */
  openInterestChangePercent: number | null;
  fundingPercent: number | null;
  /** Above zero: Futures cost more than Spot. */
  premiumPercent: number | null;
  events: MarketEvent[];
}

function findDirection(closes: number[]): MarketDirection {
  const price = closes[closes.length - 1];
  const fast = calculateEMA(closes, FAST_EMA).at(-1)!;
  const slow = calculateEMA(closes, SLOW_EMA).at(-1)!;
  if (price > fast && fast > slow) return "rising";
  return price < fast && fast < slow ? "falling" : "unclear";
}

function findMovement(closes: number[]): MarketMovement {
  const returns = calculateReturns(closes);
  const normal = calculateVolatility(returns.slice(0, -DAY));
  const ratio = normal > 0 ? calculateVolatility(returns.slice(-DAY)) / normal : 1;
  if (ratio >= MARKET_LIMITS.volatile) return "volatile";
  return ratio <= MARKET_LIMITS.calm ? "calm" : "normal";
}

function openInterestChange(rows: MarketReportInput["openInterest"]): number | null {
  const latest = rows[rows.length - 1];
  const dayBefore =
    latest && rows.find(({ time }) => time.getTime() === latest.time.getTime() - DAY * HOUR_MS);
  return dayBefore && dayBefore.amount > 0 ? (latest.amount / dayBefore.amount - 1) * 100 : null;
}

/** Null when the candles are too few or have a hole. */
export function describeMarket(input: MarketReportInput): MarketReport | null {
  const candles = input.candles.slice(-MARKET_REPORT_CANDLES);
  const latest = candles[candles.length - 1];
  if (
    candles.length < MARKET_REPORT_CANDLES ||
    latest.openTime.getTime() - candles[0].openTime.getTime() !== (candles.length - 1) * HOUR_MS
  ) {
    return null;
  }

  const closes = candles.map(({ close }) => close);
  const changePercent = (latest.close / closes[closes.length - 1 - DAY] - 1) * 100;
  const movement = findMovement(closes);
  const openInterestChangePercent = openInterestChange(input.openInterest);
  const fundingPercent = input.fundingRate === null ? null : input.fundingRate * 100;

  const events: MarketEvent[] = [];
  if (Math.abs(changePercent) >= MARKET_LIMITS.bigMove) {
    events.push(changePercent > 0 ? "big-rise" : "big-fall");
  }
  if (openInterestChangePercent !== null) {
    if (openInterestChangePercent <= -MARKET_LIMITS.openInterestJump) {
      events.push("positions-closing");
    } else if (
      openInterestChangePercent >= MARKET_LIMITS.openInterestJump &&
      Math.abs(changePercent) >= MARKET_LIMITS.priceWithOpenInterest
    ) {
      events.push(
        changePercent > 0 ? "new-positions-while-rising" : "new-positions-while-falling",
      );
    }
  }
  if (fundingPercent !== null && Math.abs(fundingPercent) >= MARKET_LIMITS.crowdedFunding) {
    events.push(fundingPercent > 0 ? "crowded-buyers" : "crowded-sellers");
  }
  if (movement === "volatile") {
    events.push("volatile");
  }

  return {
    asOf: latest.closeTime,
    price: latest.close,
    changePercent,
    direction: findDirection(closes),
    movement,
    openInterestChangePercent,
    fundingPercent,
    premiumPercent: input.premium === null ? null : input.premium * 100,
    events,
  };
}
