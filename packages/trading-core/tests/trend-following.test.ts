import { describe, expect, test } from "vitest";
import { defaultBacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle } from "../src/backtesting/backtest.types.js";
import { calculateCandleATR } from "../src/indicators/atr.js";
import { createBreakoutStrategy, createEmaCrossStrategy } from "../src/strategies/trend-following.strategy.js";

const HOUR = 3_600_000;

function toCandles(closes: number[]): Candle[] {
  return closes.map((close, index) => ({
    openTime: new Date(index * HOUR),
    closeTime: new Date((index + 1) * HOUR - 1),
    open: closes[index - 1] ?? close,
    high: Math.max(closes[index - 1] ?? close, close) + 0.5,
    low: Math.min(closes[index - 1] ?? close, close) - 0.5,
    close,
    volume: 1,
  }));
}

const flat = (length: number, price = 100) => Array.from({ length }, () => price);

describe("breakout", () => {
  const strategy = createBreakoutStrategy(20, 10);

  test("opens only when the close leaves the previous range", () => {
    const up = toCandles([...flat(30), 101]);
    expect(strategy.analyze(up)).toMatchObject({
      action: "BUY",
      stopLoss: 101 - 2 * calculateCandleATR(up, 20).at(-1)!,
    });
    const down = toCandles([...flat(30), 99]);
    expect(strategy.analyze(down)).toMatchObject({
      action: "SELL",
      stopLoss: 99 + 2 * calculateCandleATR(down, 20).at(-1)!,
    });
    // The range reaches 100.5, so a close exactly there is not outside it.
    expect(strategy.analyze(toCandles([...flat(30), 100.5])).action).toBe("HOLD");
    expect(strategy.analyze(toCandles([...flat(19), 105])).action).toBe("HOLD");
  });

  test("closes on the shorter range, without a stop that could open a new trade", () => {
    const down = toCandles([...flat(30), 99]);
    expect(strategy.analyze(down, "LONG")).toEqual({
      action: "SELL",
      reason: "Closed below the 10-candle low",
    });
    expect(strategy.analyze(down, "SHORT").action).toBe("HOLD");
    expect(strategy.analyze(toCandles([...flat(30), 101]), "SHORT")).toEqual({
      action: "BUY",
      reason: "Closed above the 10-candle high",
    });
  });
});

describe("EMA cross", () => {
  const strategy = createEmaCrossStrategy(5, 20);
  const falling = Array.from({ length: 60 }, (_, index) => 200 - index);

  test("counts a cross on its own candle and one later, not after that", () => {
    const closes = [...falling, 190, 191, 192, 193];
    const actions = [61, 62, 63].map((length) => strategy.analyze(toCandles(closes.slice(0, length))).action);
    expect(actions).toEqual(["BUY", "BUY", "HOLD"]);
    expect(strategy.analyze(toCandles(falling)).action).toBe("HOLD");
  });

  test("leaves when the averages are on the other side", () => {
    expect(strategy.analyze(toCandles(falling), "LONG")).toEqual({
      action: "SELL",
      reason: "EMA 5 fell below EMA 20",
    });
    expect(strategy.analyze(toCandles(falling), "SHORT").action).toBe("HOLD");
  });
});

test("both strategies turn from long to short in a Futures replay", () => {
  const closes = [
    ...flat(60),
    ...Array.from({ length: 60 }, (_, index) => 100 + index),
    ...Array.from({ length: 90 }, (_, index) => 160 - index),
  ];
  const candles = toCandles(closes);
  const fundingRates = new Map(candles.map(({ openTime }) => [openTime.getTime(), 0]));
  for (const strategy of [createBreakoutStrategy(20, 10), createEmaCrossStrategy(5, 20)]) {
    const { trades } = runBacktestEngine({
      candles,
      strategy,
      config: defaultBacktestConfig,
      futures: { fundingRates },
    });
    expect(trades.map(({ side }) => side)).toEqual(["LONG", "SHORT"]);
    expect(trades.every(({ pnl }) => pnl > 0)).toBe(true);
  }
});
