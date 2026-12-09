/**
 * What: Saves and reads USD-M Futures funding-rate history.
 * Why: Futures backtests need the funding that was actually paid, in order.
 */
import { prisma } from "../client.js";

export interface SaveFundingRateInput {
  symbol: string;
  fundingTime: Date;
  /** Decimal string exactly as Binance reports it. */
  fundingRate: string;
  markPrice: string | null;
}

/** Inserts new events and ignores ones already stored. Returns the number added. */
export async function saveFundingRates(rates: SaveFundingRateInput[]) {
  if (rates.length === 0) {
    return 0;
  }

  const result = await prisma.fundingRate.createMany({
    data: rates,
    skipDuplicates: true
  });

  return result.count;
}

export async function findLatestFundingRate(symbol: string) {
  return prisma.fundingRate.findFirst({
    where: { symbol },
    orderBy: { fundingTime: "desc" }
  });
}

export async function findFundingRatesByTimeRange(
  symbol: string,
  startTime: Date,
  endTimeExclusive: Date
) {
  if (
    !Number.isFinite(startTime.getTime()) ||
    !Number.isFinite(endTimeExclusive.getTime()) ||
    startTime >= endTimeExclusive
  ) {
    throw new Error("Invalid funding time range");
  }

  return prisma.fundingRate.findMany({
    where: {
      symbol,
      fundingTime: { gte: startTime, lt: endTimeExclusive }
    },
    orderBy: { fundingTime: "asc" }
  });
}
