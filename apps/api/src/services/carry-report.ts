/**
 * What: Loads what the carry report needs: recent funding and the newest hourly prices of
 * both markets.
 * Why: The description itself lives in trading-core, without a database.
 */
import { findFundingRatesByTimeRange, findLatestCandles } from "@trafind/database";
import { CARRY_DAYS, describeCarry } from "@trafind/trading-core";

const DAY_MS = 86_400_000;
/** A day before the longest window, to tell whether the history covers it. */
const HISTORY_MS = (Math.max(...CARRY_DAYS) + 1) * DAY_MS;

export async function loadCarryReport(symbol: string, now: Date) {
  const [funding, spot, futures] = await Promise.all([
    findFundingRatesByTimeRange(symbol, new Date(now.getTime() - HISTORY_MS), new Date(now.getTime() + 1)),
    // A few, because the newest candle may still be open in one market.
    findLatestCandles(symbol, "H1", 3, "SPOT"),
    findLatestCandles(symbol, "H1", 3, "USD_M_FUTURES")
  ]);
  const closedFutures = new Map(
    futures.filter(({ closeTime }) => closeTime < now).map(({ openTime, close }) => [openTime.getTime(), Number(close)])
  );
  const pair = spot
    .filter(({ closeTime, openTime }) => closeTime < now && closedFutures.has(openTime.getTime()))
    .sort((a, b) => b.openTime.getTime() - a.openTime.getTime())[0];

  const report = describeCarry({
    now,
    funding: funding.map(({ fundingTime, fundingRate }) => ({ time: fundingTime, rate: Number(fundingRate) })),
    prices: pair
      ? { openTime: pair.openTime, spot: Number(pair.close), futures: closedFutures.get(pair.openTime.getTime())! }
      : null
  });

  return {
    symbol,
    lastFunding: report.lastFunding && { ...report.lastFunding, time: report.lastFunding.time.toISOString() },
    intervalHours: report.intervalHours,
    periods: report.periods,
    basis: report.basis && { ...report.basis, openTime: report.basis.openTime.toISOString() }
  };
}
