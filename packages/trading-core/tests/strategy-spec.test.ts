/**
 * What: Tests the declarative StrategySpec: what it refuses, its canonical form, that its compiled
 * strategy trades exactly like the hand-written weekly strategy of study 12, and that it never
 * uses a candle after its decision.
 * Why: Discovery engine stage A. Generated ideas are trusted only if the compiler is.
 */
import { describe, expect, test } from "vitest";
import {
  aggregateCandles,
  canonicalSpec,
  compileStrategy,
  createWeeklyLongShortStrategy,
  defaultBacktestConfig,
  lastDecisionTime,
  rankTimeSeriesMomentum,
  runBacktestEngine,
  seededRandom,
  TAKER_FEE_RATES,
  validateStrategySpec,
  type BacktestConfig,
  type Candle,
  type PositionSide,
  type StrategySpec,
} from "../src/index.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Hourly random walk from `start`, seeded; prices stay positive. */
function walk(hours: number, seed: number, start = Date.UTC(2024, 0, 1), drift = 0): Candle[] {
  const random = seededRandom(seed);
  let price = 100;
  return Array.from({ length: hours }, (_, i) => {
    const open = price;
    price = Math.max(1, price * (1 + drift + (random() - 0.5) * 0.03));
    const high = Math.max(open, price) * (1 + random() * 0.004);
    const low = Math.min(open, price) * (1 - random() * 0.004);
    return { openTime: new Date(start + i * HOUR), closeTime: new Date(start + (i + 1) * HOUR - 1), open, high, low, close: price, volume: 10 };
  });
}

const trend = (days: number, lookback: number): StrategySpec => ({
  version: 1,
  candles: "1d",
  decideEvery: "week",
  lookback,
  long: { left: { f: "return", candles: days }, op: ">", right: 0 },
  short: { left: { f: "return", candles: days }, op: "<", right: 0 },
  stop: { percent: 0.5 },
});

const config: BacktestConfig = { ...defaultBacktestConfig, feeRate: TAKER_FEE_RATES.USD_M_FUTURES * 2, slippageRate: 0.001, riskPerTrade: 1, maxDailyLoss: 1, maxDrawdown: 1 };
const zeroFunding = (candles: Candle[]) => new Map(candles.map(({ openTime }) => [openTime.getTime(), 0.0001]));

describe("validateStrategySpec", () => {
  test("accepts a valid spec", () => {
    expect(validateStrategySpec(trend(30, 31), "USD_M_FUTURES")).toEqual([]);
  });

  test.each<[string, unknown, string]>([
    ["a short on Spot", trend(30, 31), "shorts are Futures only"],
    ["no stop", { ...trend(30, 31), stop: undefined }, "a stop is required"],
    ["an unknown field", { ...trend(30, 31), code: "process.exit()" }, 'unknown field "code"'],
    ["code as a feature", { ...trend(30, 31), long: { left: { f: "require('fs')" }, op: ">", right: 0 } }, "unknown feature"],
    ["a later feature", { ...trend(30, 31), long: { left: { f: "basis" }, op: ">", right: 0 } }, "not supported yet"],
    ["a feature longer than the lookback", trend(30, 20), "more than the lookback"],
    ["weekly decisions on hourly candles", { ...trend(3, 5), candles: "1h" }, 'needs "1d" candles'],
    ["an extra key on a feature", { ...trend(30, 31), long: { left: { f: "ema", period: 5, x: 1 }, op: ">", right: 0 } }, "takes exactly"],
    ["an unknown operator", { ...trend(30, 31), long: { left: { f: "close" }, op: ">=", right: 0 } }, "unknown operator"],
    ["a huge stop", { ...trend(30, 31), stop: { percent: 2 } }, "stop.percent"],
  ])("refuses %s", (_, spec, message) => {
    const market = _ === "a short on Spot" ? "SPOT" : "USD_M_FUTURES";
    expect(validateStrategySpec(spec, market).join("; ")).toContain(message);
  });

  test("compileStrategy refuses an invalid spec", () => {
    expect(() => compileStrategy(trend(30, 31), "SPOT")).toThrow("shorts are Futures only");
  });
});

test("the same idea written two ways has one canonical form", () => {
  const a: StrategySpec = { ...trend(5, 6), long: { all: [{ left: { f: "close" }, op: ">", right: 1 }, { left: { f: "rsi", period: 3 }, op: "<", right: 70 }] } };
  const b = JSON.parse(JSON.stringify({ stop: a.stop, long: { all: [...(a.long as { all: unknown[] }).all].reverse() }, short: a.short, lookback: 6, decideEvery: "week", candles: "1d", version: 1 })) as StrategySpec;
  expect(canonicalSpec(b)).toBe(canonicalSpec(a));
  expect(canonicalSpec({ ...a, lookback: 7 })).not.toBe(canonicalSpec(a));
});

test("decisions fall on the last closed candle or Sunday", () => {
  const sunday = Date.UTC(2024, 0, 8) - 1; // the close of Sunday 2024-01-07
  expect(lastDecisionTime(trend(5, 6), sunday)).toBe(sunday);
  expect(lastDecisionTime(trend(5, 6), sunday + 5 * DAY)).toBe(sunday);
  expect(lastDecisionTime(trend(5, 6), sunday + 7 * DAY)).toBe(sunday + 7 * DAY);
  expect(lastDecisionTime({ ...trend(5, 6), candles: "4h", decideEvery: "candle" }, Date.UTC(2024, 0, 1, 6) - 1)).toBe(Date.UTC(2024, 0, 1, 4) - 1);
});

describe("compiled weekly trend matches the hand-written study 12 strategy", () => {
  test.each([1, 2, 3, 4, 5])("seed %i", (seed) => {
    const days = 5;
    const warmup = (days + 1) * 24; // as study 12's check: no ranking before the block's eve
    const all = walk(warmup + 70 * 24, seed, Date.UTC(2024, 0, 2)); // a Tuesday: an odd block start
    const tested = all.slice(warmup);
    const start = tested[0].openTime.getTime();
    const ranked = rankTimeSeriesMomentum(new Map([["X", aggregateCandles(all, "1d")]]), days);
    const sides = new Map([...ranked].filter(([time]) => time >= start - DAY));
    const handWritten = runBacktestEngine({ candles: tested, strategy: createWeeklyLongShortStrategy("X", sides), config, futures: { fundingRates: zeroFunding(tested) } });
    const compiled = runBacktestEngine({
      candles: all,
      warmupCandles: warmup,
      strategy: compileStrategy(trend(days, days + 1), "USD_M_FUTURES"),
      config,
      futures: { fundingRates: zeroFunding(tested), executionCandles: tested },
    });
    expect(handWritten.trades.length).toBeGreaterThan(3);
    const view = (trades: typeof compiled.trades) => trades.map(({ side, entryTime, exitTime, pnl }) => ({ side, entryTime, exitTime, pnl }));
    expect(view(compiled.trades)).toEqual(view(handWritten.trades));
    expect(compiled.equityCurve.map(({ equity }) => equity)).toEqual(handWritten.equityCurve.map(({ equity }) => equity));
  });
});

describe("no lookahead", () => {
  const specs: StrategySpec[] = [
    trend(5, 6),
    { version: 1, candles: "4h", decideEvery: "candle", lookback: 30, long: { left: { f: "ema", period: 5 }, op: "crossesAbove", right: { f: "ema", period: 20 } }, short: { left: { f: "rsi", period: 14 }, op: ">", right: 70 }, stop: { atr: { period: 14, multiple: 2 } } },
    { version: 1, candles: "1h", decideEvery: "candle", lookback: 48, long: { any: [{ left: { f: "volatility", candles: 24 }, op: "<", right: 0.004 }, { left: { f: "return", candles: 12 }, op: ">", right: 0.02 }] }, stop: { percent: 0.05 }, entryWindowHours: 1 },
  ];
  const market = (spec: StrategySpec) => (spec.short ? "USD_M_FUTURES" : "SPOT");

  test.each(specs.map((spec, i) => [i, spec] as const))("spec %i: signals depend only on candles up to each hour", (_, spec) => {
    const candles = walk(40 * 24, 7);
    const lookback = compileStrategy(spec, market(spec)).lookbackCandles!;
    const positions: PositionSide[] = ["FLAT", "LONG", "SHORT"];
    // One instance across all hours (its decision is remembered, from an earlier window) against
    // a fresh one each hour; and the fresh one again with every candle between its decision and
    // the current hour changed. The decision may use only candles up to its own time.
    const kept = compileStrategy(spec, market(spec));
    for (let i = lookback; i < candles.length; i++) {
      const history = candles.slice(i - lookback + 1, i + 1);
      const position = positions.at(i % 3)!;
      const expected = compileStrategy(spec, market(spec)).analyze(history, position);
      expect(kept.analyze(history, position)).toEqual(expected);
      const decided = lastDecisionTime(spec, history.at(-1)!.closeTime.getTime());
      const changed = history.map((candle, index) =>
        candle.closeTime.getTime() > decided && index < history.length - 1
          ? { ...candle, open: candle.open * 1.5, high: candle.high * 1.5, low: candle.low * 1.5, close: candle.close * 1.5 }
          : candle,
      );
      expect(compileStrategy(spec, market(spec)).analyze(changed, position)).toEqual(expected);
    }
  });
});

test("Spot accounts never short, whatever the spec", () => {
  const candles = walk(30 * 24, 11, Date.UTC(2024, 0, 1), -0.002);
  const spec: StrategySpec = { version: 1, candles: "1h", decideEvery: "candle", lookback: 10, long: { left: { f: "return", candles: 3 }, op: ">", right: 0.01 }, stop: { percent: 0.05 } };
  const result = runBacktestEngine({ candles, strategy: compileStrategy(spec, "SPOT"), config: { ...config, feeRate: TAKER_FEE_RATES.SPOT } });
  expect(result.trades.every(({ side }) => side === "LONG")).toBe(true);
});
