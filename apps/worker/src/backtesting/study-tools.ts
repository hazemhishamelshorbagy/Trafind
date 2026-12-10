/**
 * What: Loads stored Futures history and runs a strategy on all five coins at once.
 * Why: The studies of docs/strategy-research.md must use the same data checks, costs,
 * and measures, or their results could not be compared. It only reads the database.
 */
import { findCandlesByTimeRange, findFundingRatesByTimeRange, findSymbolRules } from "@trafind/database";
import {
  defaultBacktestConfig,
  intervalDurationMs,
  isFundingTime,
  runBacktestEngine,
  TAKER_FEE_RATES,
  toStoredInterval,
  type BacktestConfig,
  type BacktestResult,
  type Candle,
  type CandleIntervalName,
  type Strategy,
} from "@trafind/trading-core";

export const SYMBOLS = ["SOLUSDT", "BTCUSDT", "ETHUSDT", "BNBUSDT", "XRPUSDT"];
export const HIDDEN = { start: new Date("2026-06-10T00:00:00Z"), end: new Date("2026-12-10T00:00:00Z") };
const BLOCKS = 4;
const WEEK_HOURS = 7 * 24;
const RESAMPLES = 10_000;
const HOUR_MS = intervalDurationMs("1h");

export const NORMAL: BacktestConfig = {
  ...defaultBacktestConfig,
  feeRate: TAKER_FEE_RATES.USD_M_FUTURES,
  slippageRate: 0.0005,
};
export const DOUBLE: BacktestConfig = {
  ...NORMAL,
  feeRate: NORMAL.feeRate * 2,
  slippageRate: NORMAL.slippageRate * 2,
};
/** Shows whether the lock or the signal decided a result. */
export const DOUBLE_WITHOUT_LOCK: BacktestConfig = { ...DOUBLE, maxDrawdown: 1 };

export interface Market {
  symbol: string;
  candles: Candle[];
  warmupCandles: number;
  hourly: Candle[];
  fundingRates: Map<number, number>;
  rules: Awaited<ReturnType<typeof findSymbolRules>>;
}

async function loadCandles(symbol: string, interval: CandleIntervalName, start: Date, end: Date) {
  const rows = await findCandlesByTimeRange(symbol, toStoredInterval(interval), start, end, "USD_M_FUTURES");
  return rows.map((row): Candle => ({
    openTime: row.openTime,
    closeTime: row.closeTime,
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: Number(row.volume),
  }));
}

function requireComplete(candles: Candle[], start: Date, end: Date, ms: number, label: string) {
  const expected = (end.getTime() - start.getTime()) / ms;
  if (
    candles.length !== expected ||
    candles.some(({ openTime }, index) => openTime.getTime() !== start.getTime() + index * ms)
  ) {
    throw new Error(`${label} has ${candles.length} of ${expected} candles, or a misplaced one`);
  }
}

export async function loadMarket(
  symbol: string,
  interval: CandleIntervalName,
  { start, end }: { start: Date; end: Date },
): Promise<Market> {
  const ms = intervalDurationMs(interval);
  const loaded = await loadCandles(symbol, interval, new Date(start.getTime() - 1000 * ms), end);
  const tested = loaded.filter(({ openTime }) => openTime >= start);
  requireComplete(tested, start, end, ms, `${symbol} ${interval}`);

  const earlier = loaded.filter(({ openTime }) => openTime < start);
  let warmupCandles = 0;
  while (earlier.at(-1 - warmupCandles)?.openTime.getTime() === start.getTime() - (warmupCandles + 1) * ms) {
    warmupCandles++;
  }

  const hourly = await loadCandles(symbol, "1h", start, end);
  requireComplete(hourly, start, end, HOUR_MS, `${symbol} 1h`);

  const events = await findFundingRatesByTimeRange(symbol, start, end);
  const fundingRates = new Map(
    events.map(({ fundingTime, fundingRate }) => [fundingTime.getTime(), Number(fundingRate)]),
  );
  const missing = hourly.find(({ openTime }) => isFundingTime(openTime) && !fundingRates.has(openTime.getTime()));
  if (missing) {
    throw new Error(`${symbol} has no funding rate at ${missing.openTime.toISOString()}`);
  }

  return {
    symbol,
    candles: loaded.slice(loaded.length - tested.length - warmupCandles),
    warmupCandles,
    hourly,
    fundingRates,
    rules: await findSymbolRules(symbol, "USD_M_FUTURES"),
  };
}

/** Each coin has its own account. A strategy that needs more than candles is built per coin. */
export function runAll<M extends Market>(
  markets: M[],
  strategy: Strategy | ((market: M) => Strategy),
  config: BacktestConfig,
) {
  const results = markets.map((market) =>
    runBacktestEngine({
      candles: market.candles,
      warmupCandles: market.warmupCandles,
      strategy: typeof strategy === "function" ? strategy(market) : strategy,
      config,
      rules: market.rules,
      futures: { fundingRates: market.fundingRates, executionCandles: market.hourly },
    }),
  );
  return summarize(results, config.initialCapital);
}

function summarize(results: BacktestResult[], initialCapital: number) {
  const combined = results[0].equityCurve.map((_, index) =>
    results.reduce((sum, { equityCurve }) => sum + equityCurve[index].equity, 0),
  );
  let peak = combined[0];
  let drawdown = 0;
  for (const equity of combined) {
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, 1 - equity / peak);
  }
  const at = (block: number) => combined[Math.round((block * (combined.length - 1)) / BLOCKS)];
  const sum = (pick: (result: BacktestResult) => number) =>
    results.reduce((total, result) => total + pick(result), 0);
  return {
    /** All accounts together, at the start and after every hour. */
    equity: combined,
    results,
    profit: combined[combined.length - 1] - combined[0],
    returnPercent: (combined[combined.length - 1] / combined[0] - 1) * 100,
    drawdownPercent: drawdown * 100,
    trades: sum(({ trades }) => trades.length),
    coins: results.map(({ finalPortfolio }) => finalPortfolio.equity - initialCapital),
    blocks: Array.from({ length: BLOCKS }, (_, block) => at(block + 1) - at(block)),
    locked: results.filter(({ riskLockedAt }) => riskLockedAt !== null).length,
    longProfit: sum(({ sides }) => sides.long.pnl),
    shortProfit: sum(({ sides }) => sides.short.pnl),
    funding: sum(({ sides }) => sides.long.funding + sides.short.funding),
  };
}

/** Profit of each week; the last one may be shorter. */
export function toWeeklyProfits(equity: number[]): number[] {
  const weeks: number[] = [];
  for (let hour = 0; hour < equity.length - 1; hour += WEEK_HOURS) {
    weeks.push(equity[Math.min(hour + WEEK_HOURS, equity.length - 1)] - equity[hour]);
  }
  return weeks;
}

/** Share of resampled histories without a profit. The seed is fixed, so it is repeatable. */
export function getLosingShare(weeks: number[]): number {
  let seed = 20261210;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  let losing = 0;
  for (let sample = 0; sample < RESAMPLES; sample++) {
    let total = 0;
    for (let week = 0; week < weeks.length; week++) {
      total += weeks[Math.floor(random() * weeks.length)];
    }
    losing += total <= 0 ? 1 : 0;
  }
  return losing / RESAMPLES;
}

export const gains = (values: number[]) => values.filter((value) => value > 0).length;
export const money = (value: number) => value.toFixed(1);
export const percent = (value: number) => `${value.toFixed(1)}%`;
