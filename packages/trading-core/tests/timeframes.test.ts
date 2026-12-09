/**
 * What: Tests the shared timeframe list, the strategy history window, backtest
 * warm-up, and funding on contracts that pay more often than every 8 hours.
 * Why: Backtest and paper must see the same candles and pay the same funding.
 */
import { describe, expect, test } from "vitest";
import {
  CANDLE_INTERVAL_NAMES,
  createPaperAccountState,
  defaultBacktestConfig,
  emaTrendPullbackStrategy,
  fromStoredInterval,
  intervalDurationMs,
  processPaperCandle,
  runBacktestEngine,
  toStoredInterval,
  type Candle,
  type PaperAccountState,
  type Strategy,
} from "../src/index.js";

const HOUR = 3_600_000;
const START = Date.UTC(2026, 0, 1);

/** A repeatable wandering price, so the real strategy both enters and exits. */
function makeCandles(count: number, candleMs = HOUR): Candle[] {
  let close = 100;
  return Array.from({ length: count }, (_, i) => {
    const open = close;
    close = open * (1 + 0.012 * Math.sin(i / 9) + 0.008 * Math.sin(i * 1.7) + 0.0004);
    return {
      openTime: new Date(START + i * candleMs),
      closeTime: new Date(START + (i + 1) * candleMs - 1),
      open,
      high: Math.max(open, close) * 1.002,
      low: Math.min(open, close) * 0.998,
      close,
      volume: 1,
    };
  });
}

const hold: Strategy = {
  name: "Hold",
  minimumCandles: 1,
  analyze: () => ({ action: "HOLD", reason: "test" }),
};

describe("candle intervals", () => {
  test("stored names round-trip and lengths increase", () => {
    expect(CANDLE_INTERVAL_NAMES.map((n) => fromStoredInterval(toStoredInterval(n)))).toEqual(
      CANDLE_INTERVAL_NAMES,
    );
    const lengths = CANDLE_INTERVAL_NAMES.map(intervalDurationMs);
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  });
});

describe("strategy history window", () => {
  test("a signal does not depend on how much older history is loaded", () => {
    const seen: string[][] = [];
    const strategy: Strategy = {
      ...hold,
      minimumCandles: 2,
      lookbackCandles: 5,
      analyze: (candles) => {
        seen.push(candles.map((c) => c.openTime.toISOString()));
        return { action: "HOLD", reason: "test" };
      },
    };
    const candles = makeCandles(30);
    const account = createPaperAccountState({
      id: "a",
      marketType: "SPOT",
      initialCapital: 1000,
      feeRate: 0.001,
      slippageRate: 0.0005,
      startTime: candles[0].openTime,
    });
    processPaperCandle(account, candles, candles[29], strategy);
    processPaperCandle(account, candles.slice(10), candles[29], strategy);

    expect(seen[0]).toHaveLength(5);
    expect(seen[0]).toEqual(seen[1]);
    expect(seen[0].at(-1)).toBe(candles[29].openTime.toISOString());
  });

  test("rejects a window shorter than the strategy's minimum", () => {
    expect(() =>
      runBacktestEngine({
        candles: makeCandles(5),
        strategy: { ...hold, minimumCandles: 3, lookbackCandles: 2 },
        config: defaultBacktestConfig,
      }),
    ).toThrow(/lookbackCandles/);
  });
});

describe("backtest warm-up", () => {
  test("starts trading, equity, and candle counts after the warm-up", () => {
    const candles = makeCandles(1500);
    const result = runBacktestEngine({
      candles,
      warmupCandles: 1000,
      strategy: emaTrendPullbackStrategy,
      config: defaultBacktestConfig,
    });

    expect(result.totalCandles).toBe(500);
    expect(result.equityCurve[0].time).toEqual(candles[1000].openTime);
    expect(result.fills.length).toBeGreaterThan(0);
    for (const fill of result.fills) {
      expect(fill.candleOpenTime.getTime()).toBeGreaterThan(candles[1000].openTime.getTime());
    }
  });

  test.each([-1, 1.5, 9])("rejects warmupCandles = %s for ten candles", (warmupCandles) => {
    expect(() =>
      runBacktestEngine({
        candles: makeCandles(10),
        warmupCandles,
        strategy: hold,
        config: defaultBacktestConfig,
      }),
    ).toThrow();
  });

  test.each(CANDLE_INTERVAL_NAMES)("runs on %s candles", (name) => {
    const result = runBacktestEngine({
      candles: makeCandles(600, intervalDurationMs(name)),
      strategy: emaTrendPullbackStrategy,
      config: defaultBacktestConfig,
    });
    expect(Number.isFinite(result.finalPortfolio.equity)).toBe(true);
  });
});

describe("funding on other schedules", () => {
  function openFutures(): PaperAccountState {
    return {
      ...createPaperAccountState({
        id: "f",
        marketType: "USD_M_FUTURES",
        initialCapital: 1000,
        feeRate: 0.0005,
        slippageRate: 0.0005,
        startTime: new Date(START),
      }),
      cash: 900,
      isolatedMargin: 100,
      assetQuantity: 1,
      averageEntryPrice: 100,
      stopLossPrice: 50,
    };
  }

  test.each([
    [1, 9],
    [4, 3],
    [8, 2],
  ])("a %ih contract is charged at each of its events", (everyHours, expected) => {
    let account = openFutures();
    let charged = 0;
    const flat = { open: 100, high: 100.1, low: 99.9, close: 100, volume: 1 };
    for (let hour = 0; hour <= 8; hour++) {
      const candle = {
        ...flat,
        openTime: new Date(START + hour * HOUR),
        closeTime: new Date(START + (hour + 1) * HOUR - 1),
      };
      const rate = hour % everyHours === 0 ? 0.0001 : undefined;
      const result = processPaperCandle(account, [candle], candle, hold, rate);
      charged += result.trades.filter((trade) => trade.action === "FUNDING").length;
      account = { ...account, ...result.account };
    }
    expect(charged).toBe(expected);
    expect(account.realizedPnl).toBeCloseTo(-0.01 * expected, 10);
  });

  test("a Futures candle that could hide funding events is refused", () => {
    const [candle] = makeCandles(1, 4 * HOUR);
    expect(() => processPaperCandle(openFutures(), [candle], candle, hold, 0.0001)).toThrow(
      /one hour or less/,
    );
  });
});
