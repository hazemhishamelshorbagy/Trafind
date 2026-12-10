/**
 * What: Saves and reads mark price, premium index, and open interest history.
 * Why: Futures research needs them by time, with no duplicates after a repair.
 */
import { prisma } from "../client.js";
import type { CandleInterval, FuturesIndexKind } from "../generated/prisma/enums.js";

export interface SaveFuturesIndexCandleInput {
  symbol: string;
  kind: FuturesIndexKind;
  interval: CandleInterval;
  openTime: Date;
  open: string;
  high: string;
  low: string;
  close: string;
}

export interface SaveOpenInterestInput {
  symbol: string;
  /** When Binance measured the value. */
  time: Date;
  openInterest: string;
  openInterestValue: string;
}

/** Ignores rows already stored. Returns the number added. */
export async function saveFuturesIndexCandles(candles: SaveFuturesIndexCandleInput[]) {
  const { count } = await prisma.futuresIndexCandle.createMany({
    data: candles,
    skipDuplicates: true
  });
  return count;
}

/** Ignores rows already stored. Returns the number added. */
export async function saveOpenInterest(rows: SaveOpenInterestInput[]) {
  const { count } = await prisma.openInterest.createMany({
    data: rows,
    skipDuplicates: true
  });
  return count;
}

export async function findFuturesIndexCandleTimes(
  symbol: string,
  kind: FuturesIndexKind,
  interval: CandleInterval,
  startTime: Date,
  endTime: Date
): Promise<Date[]> {
  const rows = await prisma.futuresIndexCandle.findMany({
    where: { symbol, kind, interval, openTime: { gte: startTime, lte: endTime } },
    select: { openTime: true }
  });
  return rows.map(({ openTime }) => openTime);
}

export async function findOpenInterestTimes(
  symbol: string,
  startTime: Date,
  endTime: Date
): Promise<Date[]> {
  const rows = await prisma.openInterest.findMany({
    where: { symbol, time: { gte: startTime, lte: endTime } },
    select: { time: true }
  });
  return rows.map(({ time }) => time);
}

/** Count and time span of the stored hourly Futures series for the given symbols. */
export async function summarizeFuturesData(symbols: string[]) {
  const [indexes, openInterest] = await Promise.all([
    prisma.futuresIndexCandle.groupBy({
      by: ["symbol", "kind"],
      where: { symbol: { in: symbols }, interval: "H1" },
      _count: { _all: true },
      _min: { openTime: true },
      _max: { openTime: true }
    }),
    prisma.openInterest.groupBy({
      by: ["symbol"],
      where: { symbol: { in: symbols } },
      _count: { _all: true },
      _min: { time: true },
      _max: { time: true }
    })
  ]);

  return [
    ...indexes.map(({ symbol, kind, _count, _min, _max }) => ({
      symbol,
      kind,
      rows: _count._all,
      first: _min.openTime!,
      last: _max.openTime!
    })),
    ...openInterest.map(({ symbol, _count, _min, _max }) => ({
      symbol,
      kind: "OPEN_INTEREST" as const,
      rows: _count._all,
      first: _min.time!,
      last: _max.time!
    }))
  ];
}

export async function findLatestFuturesIndexCandle(
  symbol: string,
  kind: FuturesIndexKind,
  interval: CandleInterval
) {
  return prisma.futuresIndexCandle.findFirst({
    where: { symbol, kind, interval },
    orderBy: { openTime: "desc" }
  });
}

/** Oldest first. */
export async function findOpenInterestByTimeRange(symbol: string, startTime: Date, endTimeExclusive: Date) {
  return prisma.openInterest.findMany({
    where: { symbol, time: { gte: startTime, lt: endTimeExclusive } },
    orderBy: { time: "asc" }
  });
}

export async function findRecentOpenInterest(symbol: string, since: Date) {
  return prisma.openInterest.findMany({
    where: { symbol, time: { gte: since } },
    orderBy: { time: "asc" }
  });
}
