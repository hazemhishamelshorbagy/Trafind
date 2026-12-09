/**
 * What: Loads what the market report needs and describes each coin.
 * Why: The description itself lives in trading-core, without a database.
 */
import {
  findLatestCandles,
  findLatestFundingRate,
  findLatestFuturesIndexCandle,
  findRecentOpenInterest
} from "@trafind/database";
import { describeMarket, MARKET_REPORT_CANDLES } from "@trafind/trading-core";

const HOUR_MS = 3_600_000;
/** Older Futures values say nothing about now, so they are left out. */
const MAX_OPEN_INTEREST_AGE_MS = 3 * HOUR_MS;
const MAX_PREMIUM_AGE_MS = 4 * HOUR_MS;
const MAX_FUNDING_AGE_MS = 9 * HOUR_MS;

export async function loadMarketReport(symbol: string, now: Date) {
  const isFresh = (time: Date | undefined, maxAge: number) =>
    time !== undefined && now.getTime() - time.getTime() <= maxAge;
  const [candles, openInterest, funding, premium] = await Promise.all([
    // One more, because the newest candle may still be open.
    findLatestCandles(symbol, "H1", MARKET_REPORT_CANDLES + 1),
    findRecentOpenInterest(symbol, new Date(now.getTime() - 28 * HOUR_MS)),
    findLatestFundingRate(symbol),
    findLatestFuturesIndexCandle(symbol, "PREMIUM_INDEX", "H1")
  ]);

  const report = describeMarket({
    candles: candles
      .filter(({ closeTime }) => closeTime < now)
      .map(({ openTime, closeTime, close }) => ({ openTime, closeTime, close: Number(close) })),
    openInterest: isFresh(openInterest.at(-1)?.time, MAX_OPEN_INTEREST_AGE_MS)
      ? openInterest.map(({ time, openInterest: amount }) => ({ time, amount: Number(amount) }))
      : [],
    fundingRate: isFresh(funding?.fundingTime, MAX_FUNDING_AGE_MS)
      ? Number(funding!.fundingRate)
      : null,
    premium: isFresh(premium?.openTime, MAX_PREMIUM_AGE_MS) ? Number(premium!.close) : null
  });

  return { symbol, report: report && { ...report, asOf: report.asOf.toISOString() } };
}
