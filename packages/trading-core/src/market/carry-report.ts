/**
 * What: Describes the Spot-Futures carry of one coin: the funding Futures sellers were paid,
 * what it would have left after the costs of opening and closing both sides, and the gap
 * between the two prices.
 * Why: People read it in the office. It states what happened and never predicts. No strategy
 * may use it before a study with its own fixed rules tests it.
 */
import { TAKER_FEE_RATES } from "../backtesting/backtest.config.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The windows the report sums funding over, in days. */
export const CARRY_DAYS = [7, 30] as const;

/** Slippage per fill, as in every backtest. */
const SLIPPAGE = 0.0005;

/**
 * Buying and later selling in Spot, and selling and later buying back the same amount in
 * Futures, all with market orders: four fills, each paying its fee and slippage.
 * As a share of the position.
 */
export const CARRY_ROUND_TRIP_COST =
  2 * (TAKER_FEE_RATES.SPOT + SLIPPAGE) + 2 * (TAKER_FEE_RATES.USD_M_FUTURES + SLIPPAGE);

/**
 * Paper Futures accounts are 1x, so the Futures side needs as much money as the Spot side.
 * Every result per position is halved to be a result on all the money used.
 */
export const CARRY_CAPITAL_PER_POSITION = 2;

export interface CarryReportInput {
  now: Date;
  /** Funding events, oldest first, as fractions. At least the last 30 days. */
  funding: readonly { time: Date; rate: number }[];
  /** The newest closed 1h candles of both markets with the same open time. */
  prices: { openTime: Date; spot: number; futures: number } | null;
}

export interface CarryPeriod {
  days: number;
  events: number;
  /** Share of events where Futures buyers paid sellers, from 0 to 1. */
  positiveShare: number;
  /** Funding a Futures seller received, as a share of the position. */
  funding: number;
  /** Funding less the round-trip costs, as a share of all the money used. */
  afterCosts: number;
  /** False when stored funding does not reach back over the whole window. */
  complete: boolean;
}

export interface CarryReport {
  lastFunding: { time: Date; rate: number } | null;
  /** The newest gap between two funding events, in hours. Binance changes it by coin. */
  intervalHours: number | null;
  periods: CarryPeriod[];
  /** Futures price above Spot, as a share of Spot. */
  basis: { openTime: Date; spot: number; futures: number; gap: number } | null;
}

export function describeCarry({ now, funding, prices }: CarryReportInput): CarryReport {
  const past = funding.filter(({ time }) => time <= now);
  const last = past.at(-1) ?? null;
  const before = past.at(-2);
  const intervalHours = last && before ? (last.time.getTime() - before.time.getTime()) / HOUR_MS : null;

  const periods = CARRY_DAYS.map((days): CarryPeriod => {
    const start = now.getTime() - days * DAY_MS;
    const events = past.filter(({ time }) => time.getTime() > start);
    const total = events.reduce((sum, { rate }) => sum + rate, 0);
    // An event at or before the start shows the history covers the whole window.
    const complete = past.some(({ time }) => time.getTime() <= start);
    return {
      days,
      events: events.length,
      positiveShare: events.length > 0 ? events.filter(({ rate }) => rate > 0).length / events.length : 0,
      funding: total,
      afterCosts: (total - CARRY_ROUND_TRIP_COST) / CARRY_CAPITAL_PER_POSITION,
      complete,
    };
  });

  return {
    lastFunding: last,
    intervalHours,
    periods,
    basis: prices && prices.spot > 0 ? { ...prices, gap: prices.futures / prices.spot - 1 } : null,
  };
}
