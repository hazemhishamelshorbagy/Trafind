import { describe, expect, test } from "vitest";
import { defaultBacktestConfig, type BacktestConfig } from "../src/backtesting/backtest.config.js";
import { backtestRiskConfig, runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle, Strategy } from "../src/backtesting/backtest.types.js";
import {
  createPaperAccountState,
  processPaperCandle,
  type PaperAccountState,
  type PaperTradeDraft,
} from "../src/paper/paper-trading.engine.js";

const HOUR = 60 * 60 * 1000;

/** Deterministic PRNG so each seed gives the same market every run. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomWalk(seed: number, count: number, volatility = 0.02): Candle[] {
  const random = mulberry32(seed);
  const start = Date.UTC(2026, 0, 1);
  const candles: Candle[] = [];
  let close = 100;

  for (let i = 0; i < count; i++) {
    // Occasional gaps exercise stop and risk-limit gap fills.
    const gap = random() < 0.05 ? (random() - 0.6) * volatility * 4 : 0;
    const open = close * (1 + gap);
    const next = open * (1 + (random() - 0.48) * volatility * 2);
    const high = Math.max(open, next) * (1 + random() * volatility);
    const low = Math.min(open, next) * (1 - random() * volatility);
    candles.push({
      openTime: new Date(start + i * HOUR),
      closeTime: new Date(start + (i + 1) * HOUR - 1),
      open,
      high,
      low,
      close: next,
      volume: 1,
    });
    close = next;
  }
  return candles;
}

/** Buys on two rising closes with a 3% stop; exits on two falling closes. */
const momentum: Strategy = {
  name: "Test momentum",
  minimumCandles: 3,
  analyze(candles) {
    if (candles.length < 3) {
      return { action: "HOLD", reason: "Warming up" };
    }
    const [a, b, c] = candles.slice(-3).map((candle) => candle.close);
    if (c > b && b > a) {
      return { action: "BUY", reason: "Two rising closes", stopLoss: c * 0.97 };
    }
    if (c < b && b < a) {
      return { action: "SELL", reason: "Two falling closes" };
    }
    return { action: "HOLD", reason: "No signal" };
  },
};

/** Replays candles the way the worker's paper-trading service does, in batches. */
function replayAsPaperAccount(
  candles: Candle[],
  config: BacktestConfig,
  batchSizes: number[],
): { state: PaperAccountState; fills: PaperTradeDraft[] } {
  const risk = backtestRiskConfig(config);
  let state = createPaperAccountState({
    id: "backtest",
    marketType: "SPOT",
    initialCapital: config.initialCapital,
    feeRate: config.feeRate,
    slippageRate: config.slippageRate,
    startTime: candles[0].openTime,
  });
  const fills: PaperTradeDraft[] = [];
  let index = 0;

  for (const size of batchSizes) {
    // Each batch starts from a copy of the stored state only, like a new
    // service run reading the account row; no in-memory engine state carries over.
    state = structuredClone(state);
    for (const end = Math.min(index + size, candles.length); index < end; index++) {
      const result = processPaperCandle(
        state,
        candles.slice(0, index + 1),
        candles[index],
        momentum,
        undefined,
        true,
        risk,
      );
      state = { ...result.account, id: state.id, lastProcessedOpenTime: candles[index].openTime };
      fills.push(...result.trades);
    }
  }

  return { state, fills };
}

describe("backtest and paper engine parity", () => {
  for (const seed of [1, 7, 42, 2026]) {
    test(`seed ${seed}: backtest fills equal a paper account replay, in any batching`, () => {
      const candles = randomWalk(seed, 400);
      const backtest = runBacktestEngine({ candles, strategy: momentum, config: defaultBacktestConfig });

      // The backtest closes any open position at the end; compare fills before that.
      const backtestFills = backtest.fills.filter((fill) => fill.reason !== "End of backtest");
      expect(backtestFills.length).toBeGreaterThan(0);

      for (const batches of [[400], [1, 99, 150, 150], [37, 37, 37, 289]]) {
        const paper = replayAsPaperAccount(candles, defaultBacktestConfig, batches);
        expect(paper.fills).toEqual(backtestFills);
      }
    });
  }

  test("closed trades reconcile with fills and final equity", () => {
    const candles = randomWalk(99, 400);
    const result = runBacktestEngine({ candles, strategy: momentum, config: defaultBacktestConfig });

    const fillPnl = result.fills.reduce((sum, fill) => sum + fill.realizedPnl, 0);
    const tradePnl = result.trades.reduce((sum, trade) => sum + trade.pnl, 0);
    expect(tradePnl).toBeCloseTo(fillPnl, 8);
    expect(result.finalPortfolio.assetQuantity).toBe(0);
    expect(result.finalPortfolio.equity).toBeCloseTo(defaultBacktestConfig.initialCapital + tradePnl, 8);
    expect(result.performance.netProfit).toBeCloseTo(tradePnl, 8);
  });
});

function candle(hour: number, open: number, high: number, low: number, close: number): Candle {
  const start = Date.UTC(2026, 0, 1) + hour * HOUR;
  return {
    openTime: new Date(start),
    closeTime: new Date(start + HOUR - 1),
    open,
    high,
    low,
    close,
    volume: 1,
  };
}

/** Buys on the first candle with the given stop, then holds forever. */
function buyOnceStrategy(stopLoss: number): Strategy {
  return {
    name: "Buy once",
    minimumCandles: 1,
    analyze(history) {
      return history.length === 1
        ? { action: "BUY", reason: "Entry", stopLoss }
        : { action: "HOLD", reason: "Hold" };
    },
  };
}

const frictionless: BacktestConfig = { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0 };

describe("shared engine behavior in backtests", () => {
  test("sizes the entry so the stop loses riskPerTrade of equity", () => {
    const result = runBacktestEngine({
      candles: [candle(0, 100, 101, 99, 100), candle(1, 100, 101, 99, 100), candle(2, 100, 101, 99, 100)],
      strategy: buyOnceStrategy(95),
      config: frictionless,
    });
    // 1% of 1000 = 10 at risk over 5 per unit = 2 units.
    expect(result.fills[0]).toMatchObject({ action: "BUY", executionPrice: 100, quantity: 2 });
  });

  test("caps the entry at available cash", () => {
    const result = runBacktestEngine({
      candles: [candle(0, 100, 101, 99, 100), candle(1, 100, 101, 99.9, 100), candle(2, 100, 101, 99.9, 100)],
      strategy: buyOnceStrategy(99.95),
      config: frictionless,
    });
    // Risk sizing alone would buy 200 units; 1000 cash buys 10.
    expect(result.fills[0].quantity).toBeCloseTo(10, 10);
  });

  test("a stop that gaps fills at the open, less slippage", () => {
    const config = { ...defaultBacktestConfig, feeRate: 0 };
    const result = runBacktestEngine({
      candles: [candle(0, 100, 101, 99, 100), candle(1, 100, 101, 99.5, 100), candle(2, 98, 99, 97, 98)],
      strategy: buyOnceStrategy(99),
      config,
    });
    const exit = result.fills.find((fill) => fill.action === "SELL");
    expect(exit?.executionPrice).toBeCloseTo(98 * (1 - config.slippageRate), 10);
    expect(result.trades[0].exitReason).toBe("STOP_LOSS");
  });

  test("the daily loss limit force-closes a position (old backtest only blocked entries)", () => {
    // A wide stop, so only the 3% daily limit can trigger. 10 units at 100 = all capital.
    const result = runBacktestEngine({
      candles: [
        candle(0, 100, 100, 100, 100),
        candle(1, 100, 100, 100, 100),
        candle(2, 100, 100, 95, 96),
        candle(3, 96, 96, 96, 96),
      ],
      strategy: buyOnceStrategy(1),
      config: { ...frictionless, riskPerTrade: 1 },
    });

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0].exitReason).toBe("DAILY_LOSS_LIMIT");
    // Equity 1000 → 970 is the threshold: exit at 97, not the 95 low.
    expect(result.trades[0].exitPrice).toBeCloseTo(97, 10);
    expect(result.finalPortfolio.equity).toBeCloseTo(970, 8);
  });

  test("the max drawdown lock blocks every later entry", () => {
    const strategy: Strategy = {
      name: "Always buy",
      minimumCandles: 1,
      analyze(history) {
        const close = history[history.length - 1].close;
        return { action: "BUY", reason: "Entry", stopLoss: close * 0.5 };
      },
    };
    const result = runBacktestEngine({
      candles: [
        candle(0, 100, 100, 100, 100),
        candle(1, 100, 100, 100, 100),
        candle(2, 100, 100, 85, 88),
        ...Array.from({ length: 5 }, (_, i) => candle(3 + i, 88, 90, 88, 89)),
      ],
      strategy,
      config: { ...frictionless, riskPerTrade: 1, maxDailyLoss: 1 },
    });

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0].exitReason).toBe("MAX_DRAWDOWN_LIMIT");
    expect(result.riskLockedAt).toEqual(result.trades[0].exitTime);
    expect(result.fills.filter((fill) => fill.action === "BUY")).toHaveLength(1);
  });

  test("an open position is closed at the last close as END_OF_BACKTEST", () => {
    const result = runBacktestEngine({
      candles: [candle(0, 100, 101, 99, 100), candle(1, 100, 101, 99, 100), candle(2, 100, 106, 99, 105)],
      strategy: buyOnceStrategy(95),
      config: frictionless,
    });
    const last = result.trades[result.trades.length - 1];
    expect(last.exitReason).toBe("END_OF_BACKTEST");
    expect(last.exitPrice).toBe(105);
    expect(last.exitTime).toEqual(new Date(Date.UTC(2026, 0, 1) + 3 * HOUR - 1));
    expect(result.equityCurve[result.equityCurve.length - 1].equity).toBeCloseTo(1010, 8);
  });

  test("rejects configurations the engine cannot honor", () => {
    const candles = [candle(0, 100, 101, 99, 100), candle(1, 100, 101, 99, 100)];
    expect(() =>
      runBacktestEngine({ candles, strategy: momentum, config: { ...defaultBacktestConfig, maxOpenPositions: 2 } }),
    ).toThrow(/exactly one open position/);
    expect(() =>
      runBacktestEngine({ candles, strategy: momentum, config: { ...defaultBacktestConfig, riskPerTrade: 0 } }),
    ).toThrow(/riskPerTrade/);
  });
});
