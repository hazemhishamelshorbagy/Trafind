/**
 * What: Point-in-time Futures coins for generated studies: study 8's 20 most traded USDT
 * perpetuals before each of its 8 blocks, with hourly candles, funding, and the days of history
 * before each block as warm-up.
 * Why: Discovery engine. Every batch of generated strategies runs on the same coins and data,
 * chosen without hindsight and already cached, through runGroups. Each block is one group of
 * fresh accounts; a block is used only when it lies inside the period.
 */
import type { StudyPeriod } from "@trafind/trading-core";
import { BLOCK_STARTS, loadCoin, readUniverse } from "../backtesting/long-short-study.js";
import type { Market } from "../backtesting/study-tools.js";

const DAY_MS = 86_400_000;
const LAST_END = "2026-12-10";
/** Days cached before each block (study 8's HISTORY_DAYS). */
export const WARMUP_DAYS_AVAILABLE = 35;

/** The blocks' end dates; the fourth block ends early, where the half-year blocks begin. */
export const blockEnd = (block: number) => (block === 3 ? "2024-12-10" : (BLOCK_STARTS[block + 1] ?? LAST_END));

export const FUTURES_UNIVERSE_NAME = "study 8: 20 most traded USDT perpetuals before each block, point in time";

/** Blocks of study 8 whose dates lie inside `period`. */
export function blocksIn(period: StudyPeriod): number[] {
  return BLOCK_STARTS.flatMap((first, block) => (first >= period.start && blockEnd(block) <= period.end ? [block] : []));
}

/**
 * One group of markets per block inside `period`; each coin's candles start `warmupDays` before
 * the block (at most 35) and the engine trades from the block's first hour.
 */
export function loadFuturesBlocks(period: StudyPeriod, warmupDays = WARMUP_DAYS_AVAILABLE): Market[][] {
  if (!Number.isInteger(warmupDays) || warmupDays < 0 || warmupDays > WARMUP_DAYS_AVAILABLE) {
    throw new Error(`warmupDays must be a whole number from 0 to ${WARMUP_DAYS_AVAILABLE}`);
  }
  const blocks = blocksIn(period);
  if (!blocks.length) throw new Error(`No block lies inside ${period.start} to ${period.end}`);
  const universe = readUniverse();
  return blocks.map((block) => {
    const start = Date.parse(BLOCK_STARTS[block]);
    const end = Date.parse(blockEnd(block));
    return universe[BLOCK_STARTS[block]].map((symbol) => loadCoin(symbol, block)).flatMap((coin): Market[] => {
      const all = coin.hourly.filter(({ openTime }) => openTime.getTime() >= start - warmupDays * DAY_MS && openTime.getTime() < end);
      const tested = all.filter(({ openTime }) => openTime.getTime() >= start);
      return tested.length < 2
        ? []
        : [{ symbol: coin.symbol, candles: all, warmupCandles: all.length - tested.length, hourly: tested, fundingRates: coin.funding, rules: null }];
    });
  });
}
