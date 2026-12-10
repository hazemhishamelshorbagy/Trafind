import { describe, expect, test } from "vitest";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle, Strategy, TradeTiming } from "../src/backtesting/backtest.types.js";
import { calculateADX } from "../src/indicators/adx.js";
import { calculateEMA } from "../src/indicators/moving-averages.js";
import { calculateRSI } from "../src/indicators/rsi.js";
import { classifyRegime, createHigherTrendLookup } from "../src/market/market-regime.js";
import {
  createBandFadeStrategy,
  createRegimeTrendStrategy,
  createRsiPullbackStrategy,
  createSqueezeStrategy,
  BAND_FADE,
} from "../src/strategies/regime.strategy.js";
import { createRelativeMomentumStrategy, rankByMomentum } from "../src/strategies/relative-momentum.strategy.js";
import { getAvailableStrategies } from "../src/strategies/strategy-registry.js";

const HOUR = 3_600_000;
const START = Date.UTC(2025, 0, 1);

function toCandles(closes: number[], wick = 0.001): Candle[] {
  return closes.map((close, index) => {
    const open = closes[Math.max(0, index - 1)];
    return {
      openTime: new Date(START + index * HOUR),
      closeTime: new Date(START + (index + 1) * HOUR - 1),
      open,
      high: Math.max(open, close) * (1 + wick),
      low: Math.min(open, close) * (1 - wick),
      close,
      volume: 1,
    };
  });
}

/** Repeatable noise that is pulled back to 100. */
function noise(length: number, pull: number, size: number): number[] {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let price = 100;
  return Array.from({ length }, () => {
    price += pull * (100 - price) + size * (random() + random() + random() - 1.5);
    return price;
  });
}

const free = { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0, maxDailyLoss: 1, maxDrawdown: 1 };
const steady = (slope: number, adx: number) => () => ({ slope, adx });
const hoursBetween = (from: Date, to: Date) => (to.getTime() - from.getTime()) / HOUR;

describe("ADX", () => {
  test("is 100 in a one-way market and matches Wilder's running sums", () => {
    expect(calculateADX(toCandles(Array.from({ length: 60 }, (_, i) => 100 + i)), 14).at(-1)).toBeCloseTo(100);

    const candles = toCandles(noise(80, 0.1, 2), 0.004);
    const period = 5;
    let [range, plus, minus] = [0, 0, 0];
    const dx: number[] = [];
    for (let i = 1; i < candles.length; i++) {
      const [now, before] = [candles[i], candles[i - 1]];
      const tr = Math.max(now.high, before.close) - Math.min(now.low, before.close);
      const up = now.high - before.high;
      const down = before.low - now.low;
      const shrink = i > period ? 1 - 1 / period : 1;
      range = range * shrink + tr;
      plus = plus * shrink + (up > down && up > 0 ? up : 0);
      minus = minus * shrink + (down > up && down > 0 ? down : 0);
      if (i >= period) {
        const [pdi, mdi] = [plus / range, minus / range];
        dx.push((100 * Math.abs(pdi - mdi)) / (pdi + mdi));
      }
    }
    let adx = dx.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
    for (const value of dx.slice(period)) {
      adx = (adx * (period - 1) + value) / period;
    }
    expect(calculateADX(candles, period).at(-1)).toBeCloseTo(adx, 9);
    expect(calculateADX(candles.slice(0, 10), period)).toHaveLength(1);
    expect(() => calculateADX(candles.slice(0, 9), period)).toThrow("Invalid ADX input");
  });
});

describe("market regime", () => {
  test("needs strength for a trend and takes its direction from the slope", () => {
    expect(classifyRegime(24.9, 0.1)).toBe("RANGING");
    expect(classifyRegime(25, 0.1)).toBe("TRENDING_UP");
    expect(classifyRegime(40, -0.1)).toBe("TRENDING_DOWN");
  });

  test("a longer candle counts only after it has closed, whatever follows", () => {
    const closes = noise(140, 0, 1);
    const candles = toCandles(closes);
    const lookup = createHigherTrendLookup(candles);
    expect(lookup(candles[98].closeTime)).toBeNull();

    const ema = calculateEMA(closes.slice(0, 121), 50);
    expect(lookup(candles[120].closeTime)!.slope).toBeCloseTo(ema.at(-1)! / ema.at(-6)! - 1, 12);
    // Still the same value just before the next one closes.
    expect(lookup(new Date(candles[121].closeTime.getTime() - 1))).toEqual(lookup(candles[120].closeTime));

    const other = createHigherTrendLookup(toCandles([...closes.slice(0, 121), ...closes.slice(121).map((c) => c * 3)]));
    expect(other(candles[120].closeTime)).toEqual(lookup(candles[120].closeTime));
  });
});

test("the engine tells a strategy when its position was opened and closed", () => {
  const seen: TradeTiming[] = [];
  const strategy: Strategy = {
    name: "Timing",
    minimumCandles: 1,
    analyze(candles, position, timing = {}) {
      seen.push(timing);
      if (candles.length === 1) return { action: "BUY", reason: "in", stopLoss: 50 };
      if (candles.length === 3) return { action: "SELL", reason: "out" };
      // Opens and is stopped inside the next candle.
      if (candles.length === 5) return { action: "BUY", reason: "in", stopLoss: 99 };
      return { action: "HOLD", reason: "" };
    },
  };
  const candles = toCandles([100, 100, 100, 100, 100, 90, 90]);
  runBacktestEngine({ candles, strategy, config: free });
  const at = (index: number) => candles[index].openTime;
  expect(seen).toEqual([
    {},
    { entryTime: at(1) },
    { entryTime: at(1) },
    { lastExitTime: at(3) },
    { lastExitTime: at(3) },
    { lastExitTime: at(5) },
    { lastExitTime: at(5) },
  ]);
});

describe("regime trend", () => {
  const closes = [
    ...Array.from({ length: 600 }, (_, i) => 200 - i * 0.1),
    ...Array.from({ length: 120 }, (_, i) => 140 + i * 0.8),
    ...Array.from({ length: 200 }, (_, i) => 236 - i * 0.8),
  ];
  const candles = toCandles(closes);

  test("enters one candle after the cross, and leaves when the averages cross back", () => {
    const { trades } = runBacktestEngine({ candles, strategy: createRegimeTrendStrategy(steady(1, 0)), config: free });
    const gap = (index: number) => {
      const history = closes.slice(index - 499, index + 1);
      return calculateEMA(history, 25).at(-1)! - calculateEMA(history, 100).at(-1)!;
    };
    const cross = closes.findIndex((_, index) => index > 600 && gap(index) > 0);
    expect(trades).toHaveLength(1);
    expect(trades[0].entryTime).toEqual(candles[cross + 2].openTime);
    const back = closes.findIndex((_, index) => index > cross && gap(index) < 0);
    expect(trades[0]).toMatchObject({ exitTime: candles[back + 1].openTime, exitReason: "STRATEGY_EXIT" });
  });

  test("does nothing against the longer trend or without one", () => {
    for (const higher of [steady(-1, 50), () => null]) {
      const { trades } = runBacktestEngine({ candles, strategy: createRegimeTrendStrategy(higher), config: free });
      expect(trades).toHaveLength(0);
    }
  });
});

describe("band fade", () => {
  const candles = toCandles(noise(12_000, 0.08, 1));
  const run = (settings = BAND_FADE) =>
    runBacktestEngine({ candles, strategy: createBandFadeStrategy(steady(1, 0), settings), config: free }).trades;

  test("holds at most 20 candles and waits 5 after every exit", () => {
    const trades = run({ ...BAND_FADE, turningCandles: 1 });
    expect(trades.length).toBeGreaterThan(10);
    for (const [index, trade] of trades.entries()) {
      expect(hoursBetween(trade.entryTime, trade.exitTime)).toBeLessThanOrEqual(20);
      if (index > 0) {
        // Five whole candles after the one of the exit, then the next open.
        expect(hoursBetween(trades[index - 1].exitTime, trade.entryTime)).toBeGreaterThanOrEqual(6);
      }
    }
    expect(run().length).toBeLessThan(trades.length);
  });

  test("never trades a trending market", () => {
    expect(run({ ...BAND_FADE, turningCandles: 1, adxThreshold: 0 })).toHaveLength(0);
  });
});

describe("squeeze breakout", () => {
  const quiet = Array.from({ length: 120 }, (_, i) => 100 + (i % 2 ? 1 : -1) * (i < 90 ? 1 : 0.1));
  const wide = Array.from({ length: 150 }, (_, i) => 100 + (i % 2 ? 1 : -1) * 1.5);
  const candles = toCandles([...wide, ...quiet, 101, 102, 103, 104, 105, 106, 107, 108]);

  test("follows a close outside narrow bands and leaves when they are wide again", () => {
    const { trades } = runBacktestEngine({ candles, strategy: createSqueezeStrategy(steady(1, 30)), config: free });
    expect(trades).toHaveLength(1);
    expect(trades[0].entryTime).toEqual(candles[271].openTime);
    expect(trades[0].exitReason).toBe("STRATEGY_EXIT");
  });

  test("ignores it when the longer trend is weak or points down", () => {
    for (const higher of [steady(1, 20), steady(-1, 30)]) {
      expect(runBacktestEngine({ candles, strategy: createSqueezeStrategy(higher), config: free }).trades).toHaveLength(0);
    }
  });
});

test("RSI(2) pullback buys only sharp falls above the average, for at most 5 candles", () => {
  const closes = noise(3000, 0.001, 1).map((price, index) => price + index * 0.02);
  const candles = toCandles(closes);
  const { trades } = runBacktestEngine({ candles, strategy: createRsiPullbackStrategy(), config: free });
  expect(trades.length).toBeGreaterThan(20);
  for (const trade of trades) {
    const signal = candles.findIndex(({ openTime }) => openTime.getTime() === trade.entryTime.getTime()) - 1;
    expect(calculateRSI(closes.slice(0, signal + 1), 2).at(-1)).toBeLessThan(5);
    const average = closes.slice(signal - 199, signal + 1).reduce((sum, close) => sum + close, 0) / 200;
    expect(closes[signal]).toBeGreaterThan(average);
    expect(hoursBetween(trade.entryTime, trade.exitTime)).toBeLessThanOrEqual(5);
  }
});

describe("relative momentum", () => {
  const growth = new Map(
    Array.from({ length: 10 }, (_, coin): [string, Candle[]] => [
      `C${coin}`,
      toCandles(Array.from({ length: 260 }, (_, i) => 100 * (1 + (coin - 4.5) * 0.0001) ** i)),
    ]),
  );
  const closeTime = (index: number) => growth.get("C0")![index].closeTime.getTime();

  test("picks the best and the worst fifth of the coins that still trade", () => {
    const sides = rankByMomentum(growth, 20);
    expect(sides.has(closeTime(19))).toBe(false);
    const picked = (index: number, side: string) =>
      [...sides.get(closeTime(index))!].filter(([, value]) => value === side).map(([coin]) => coin).sort();
    expect(picked(250, "LONG")).toEqual(["C8", "C9"]);
    expect(picked(250, "SHORT")).toEqual(["C0", "C1"]);

    const stopped = new Map(growth).set("C9", growth.get("C9")!.slice(0, 100));
    const later = rankByMomentum(stopped, 20).get(closeTime(150))!;
    expect(later.size).toBe(9);
    expect(later.get("C8")).toBe("LONG");
  });

  test("holds a coin while it is in its group, and nothing after the loss limit", () => {
    const sides = rankByMomentum(growth, 20);
    const candles = growth.get("C0")!;
    const run = (stoppedFrom?: number) =>
      runBacktestEngine({
        candles,
        warmupCandles: 200,
        strategy: createRelativeMomentumStrategy("C0", sides, 10, stoppedFrom),
        config: { ...free, riskPerTrade: 0.1 },
        futures: { fundingRates: new Map(candles.map(({ openTime }) => [openTime.getTime(), 0])) },
      }).trades;
    expect(run()).toMatchObject([{ side: "SHORT", exitReason: "END_OF_BACKTEST" }]);
    expect(run(closeTime(230))).toMatchObject([{ side: "SHORT", exitTime: candles[231].openTime }]);
  });
});

test("none of them can be given to a paper account", () => {
  expect(getAvailableStrategies()).toEqual([
    "EMA Trend Pullback",
    "EMA Trend Pullback Long/Short",
    "EMA cross 20/100",
  ]);
});
