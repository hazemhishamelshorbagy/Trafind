/**
 * What: Finds database gaps, recollects them, and verifies repair results.
 * Why: Turns detected quality problems into a completed and checked recovery range.
 */
import {
  BinanceInterval,
  BinanceMarketType
} from "../types/market.types.js";
import { checkDatabaseCandleQuality } from "./data-quality.service.js";
import { collectAndSaveHistoricalData } from "./historical-data.service.js";
import { log } from "../observability/index.js";


interface RepairParams {
  symbol: string;
  interval: BinanceInterval;
  marketType?: BinanceMarketType;
  startTime: Date;
  endTime: Date;
}

export async function repairMissingCandles({
  symbol,
  interval,
  marketType = "SPOT",
  startTime,
  endTime
}: RepairParams) {
  const fields = { symbol, interval, marketType };
  log.debug("Starting data repair", fields);

  // Step 1: Detect missing candles.
  const qualityResult = await checkDatabaseCandleQuality({
    symbol,
    interval,
    marketType,
    startTime,
    endTime
  });

  const missingCandles = qualityResult.missingCandles;

  if (missingCandles.length === 0) {
    log.debug("No missing candles found", fields);

    return {
      repaired: 0,
      remaining: 0
    };
  }

log.info("Missing candles detected", {
  ...fields,
  count: missingCandles.length,
  first: missingCandles[0],
  last: missingCandles[missingCandles.length - 1]
});
  // Step 2: Recover the affected historical range.
  const recoveryResult = await collectAndSaveHistoricalData({
    symbol,
    interval,
    marketType,
    startTime: missingCandles[0].getTime(),
    endTime: missingCandles[missingCandles.length - 1].getTime(),
    resumeFromLatest: false
  });

  // Step 3: Verify the repaired range.
  const verificationResult = await checkDatabaseCandleQuality({
    symbol,
    interval,
    marketType,
    startTime,
    endTime
  });

  const remaining = verificationResult.missingCandles.length;

  log.info("Data repair completed", {
    ...fields,
    recovered: recoveryResult.totalSaved,
    remaining
  });

  return {
    repaired: recoveryResult.totalSaved,
    remaining
  };
}