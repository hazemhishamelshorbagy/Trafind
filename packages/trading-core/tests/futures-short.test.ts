/**
 * What: Tests short positions, funding, and the Futures backtest replay.
 * Why: A wrong sign here would turn losses into profits without any error.
 */
import { describe, expect, test } from "vitest";
import { defaultBacktestConfig, type BacktestConfig } from "../src/backtesting/backtest.config.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle, PositionSide, Strategy, TradingSignal } from "../src/backtesting/backtest.types.js";
import {
  createPaperAccountState,
  LIQUIDATION_REASON,
  processPaperCandle,
  STOP_LOSS_REASON,
  type PaperAccountState,
  type PaperRiskConfig,
  type PaperTradeDraft,
} from "../src/paper/paper-trading.engine.js";
import { projectPaperAccountMetrics } from "../src/paper/risk-metrics.js";
import { ceilToStep } from "../src/paper/symbol-rules.js";
import {
  emaTrendPullbackLongShortStrategy,
  emaTrendPullbackStrategy,
} from "../src/strategies/ema-trend-pullback.strategy.js";

const HOUR = 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1);
/** Wide limits, so only the rule under test can close a position. */
const noLimits: PaperRiskConfig = { riskPerTrade: 1, maxDailyLoss: 1, maxDrawdown: 1 };
const hold: Strategy = {
  name: "Hold",
  minimumCandles: 1,
  analyze: () => ({ action: "HOLD", reason: "Hold" }),
};

function candle(hour: number, open: number, high: number, low: number, close: number, hours = 1): Candle {
  return {
    openTime: new Date(START + hour * HOUR),
    closeTime: new Date(START + (hour + hours) * HOUR - 1),
    open,
    high,
    low,
    close,
    volume: 1,
  };
}

function account(overrides: Partial<PaperAccountState> = {}): PaperAccountState {
  return {
    ...createPaperAccountState({
      id: "short",
      marketType: "USD_M_FUTURES",
      initialCapital: 1000,
      feeRate: 0,
      slippageRate: 0,
      startTime: new Date(START),
    }),
    ...overrides,
  };
}

/** Short 5 units from 100 at 1x: 500 margin and 500 free cash. */
const shortFive = {
  cash: 500,
  assetQuantity: -5,
  averageEntryPrice: 100,
  isolatedMargin: 500,
  stopLossPrice: 110,
};

const run = (
  state: PaperAccountState,
  next: Candle,
  { strategy = hold, rate, risk = noLimits }: { strategy?: Strategy; rate?: number; risk?: PaperRiskConfig } = {},
) => processPaperCandle(state, [next], next, strategy, rate, true, risk);

describe("short positions", () => {
  test("a short gains when the price falls and loses when it rises", () => {
    expect(run(account(shortFive), candle(1, 100, 100, 90, 90)).account.equity).toBeCloseTo(1050, 10);
    expect(run(account(shortFive), candle(1, 100, 105, 100, 105)).account.equity).toBeCloseTo(975, 10);
  });

  test("SELL with a stop opens a short sized so the stop loses the risked amount, costs included", () => {
    const opened = run(
      account({ pendingAction: "SELL", pendingStopLoss: 105, feeRate: 0.001, slippageRate: 0.0005 }),
      candle(1, 100, 100, 100, 100),
      { risk: { ...noLimits, riskPerTrade: 0.01 } },
    );
    const [entry] = opened.trades;
    expect(entry.action).toBe("SELL");
    expect(entry.executionPrice).toBeCloseTo(99.95, 10);
    expect(entry.quantity).toBeGreaterThan(0);
    expect(opened.account.assetQuantity).toBe(-entry.quantity);

    const stopped = run({ ...opened.account, id: "short" }, candle(2, 100, 106, 100, 106));
    expect(stopped.trades[0]).toMatchObject({ action: "BUY", reason: STOP_LOSS_REASON });
    expect(stopped.trades[0].executionPrice).toBeCloseTo(105 * 1.0005, 10);
    expect(stopped.account.equity).toBeCloseTo(990, 8);
    expect(stopped.account).toMatchObject({ assetQuantity: 0, isolatedMargin: 0 });
  });

  test("a short never uses more margin than the account holds", () => {
    const { account: after } = run(
      account({ pendingAction: "SELL", pendingStopLoss: 100.01, feeRate: 0.001 }),
      candle(1, 100, 100, 100, 100),
    );
    expect(after.cash).toBeGreaterThanOrEqual(-1e-9);
    expect(after.isolatedMargin).toBeLessThanOrEqual(1000);
  });

  test("a stop that gaps fills at the worse open", () => {
    const { trades } = run(account(shortFive), candle(1, 115, 116, 114, 115));
    expect(trades[0]).toMatchObject({ action: "BUY", executionPrice: 115, reason: STOP_LOSS_REASON });
    expect(trades[0].realizedPnl).toBeCloseTo(-75, 10);
  });

  test("BUY closes a short at the next open and does not also open a long", () => {
    const result = run(
      account({ ...shortFive, pendingAction: "BUY", pendingStopLoss: 80 }),
      candle(1, 95, 96, 94, 95),
    );
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({ action: "BUY", executionPrice: 95, realizedPnl: 25 });
    expect(result.account.assetQuantity).toBe(0);
  });

  test.each([
    ["SELL without a stop", "USD_M_FUTURES", undefined],
    ["SELL on Spot", "SPOT", 110],
  ] as const)("%s never opens a short", (_name, marketType, stopLoss) => {
    const strategy: Strategy = {
      ...hold,
      analyze: () => ({ action: "SELL", reason: "Exit", stopLoss }),
    };
    const first = run(account({ marketType }), candle(1, 100, 100, 100, 100), { strategy });
    expect(first.account.pendingAction).toBeNull();
    const forced = run(
      account({ marketType, pendingAction: "SELL", pendingStopLoss: stopLoss ?? null }),
      candle(1, 100, 100, 100, 100),
    );
    expect(forced.trades).toHaveLength(0);
  });

  test("a stop on the wrong side of the open is refused", () => {
    const { trades } = run(account({ pendingAction: "SELL", pendingStopLoss: 99 }), candle(1, 100, 100, 100, 100));
    expect(trades).toHaveLength(0);
  });

  test("the daily loss limit closes a short at the threshold price", () => {
    const { trades } = run(account({ ...shortFive, stopLossPrice: 200 }), candle(1, 100, 112, 100, 111), {
      risk: { ...noLimits, maxDailyLoss: 0.03 },
    });
    // 3% of 1000 is 30, which is 6 on each of 5 units.
    expect(trades[0].reason).toBe("DAILY_LOSS_LIMIT");
    expect(trades[0].executionPrice).toBeCloseTo(106, 10);
  });

  test("liquidation leaves the maintenance margin, and a doubled open cannot lose more than the margin", () => {
    const full = { cash: 0, assetQuantity: -10, averageEntryPrice: 100, isolatedMargin: 1000, stopLossPrice: 500 };
    const liquidation = 200 / 1.005;
    const inside = run(account(full), candle(1, 100, 250, 100, 240));
    const gapped = run(account(full), candle(1, 300, 310, 290, 300));
    for (const result of [inside, gapped]) {
      expect(result.trades[0].reason).toBe(LIQUIDATION_REASON);
      expect(result.trades[0].executionPrice).toBeCloseTo(liquidation, 8);
      expect(result.account.equity).toBeCloseTo(0.005 * liquidation * 10, 8);
    }
  });

  test("stops round away from the entry", () => {
    expect(ceilToStep(100.001, 0.01)).toBe(100.01);
    expect(ceilToStep(100.01, 0.01)).toBe(100.01);
    expect(ceilToStep(0.3, 0.1)).toBe(0.3);
    expect(ceilToStep(1234, 1000)).toBe(2000);
  });

  test("account metrics name a short and show a positive size", () => {
    const { position, unrealizedPnl } = projectPaperAccountMetrics({
      ...account(shortFive),
      lastMarkPrice: 90,
      status: "ACTIVE",
    });
    expect(position).toMatchObject({ direction: "short", quantity: 5, hasOpenPosition: true });
    expect(unrealizedPnl).toBe(50);
  });
});

describe("funding", () => {
  test.each([
    ["a short receives a positive rate", 0.001, 0.5],
    ["a short pays a negative rate", -0.001, -0.5],
  ])("%s", (_name, rate, amount) => {
    const { trades, account: after } = run(account(shortFive), candle(8, 100, 100, 100, 100), { rate });
    expect(trades[0]).toMatchObject({ action: "FUNDING", quantity: 5 });
    expect(trades[0].fundingAmount).toBeCloseTo(amount, 10);
    expect(after.equity).toBeCloseTo(1000 + amount, 10);
  });

  test("a short without the mandatory 8h rate is an error, not free", () => {
    expect(() => run(account(shortFive), candle(8, 100, 100, 100, 100))).toThrow(/funding rate/);
  });
});

/** Follows a list of signals, one per candle of the strategy. */
function scripted(signals: Record<number, TradingSignal>): Strategy {
  return {
    name: "Scripted",
    minimumCandles: 1,
    analyze: (candles) => signals[candles.length - 1] ?? { action: "HOLD", reason: "Hold" },
  };
}

const frictionless: BacktestConfig = { ...defaultBacktestConfig, feeRate: 0, slippageRate: 0, riskPerTrade: 0.01 };
const flat = (count: number, price = 100) =>
  Array.from({ length: count }, (_, hour) => candle(hour, price, price, price, price));

describe("Futures backtest", () => {
  test("a trade's profit includes its funding and reconciles with equity", () => {
    const candles = [...flat(10), candle(10, 100, 100, 95, 95), candle(11, 95, 95, 95, 95)];
    const result = runBacktestEngine({
      candles,
      strategy: scripted({ 0: { action: "SELL", reason: "Short", stopLoss: 110 }, 10: { action: "BUY", reason: "Cover" } }),
      config: frictionless,
      futures: { fundingRates: new Map([[START, 0.01], [START + 4 * HOUR, 0.001], [START + 8 * HOUR, 0.002]]) },
    });
    // 10 at risk over 10 per unit is 1 unit; funding is 0.1 + 0.2, the price gives 5.
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({ side: "SHORT", entryPrice: 100, exitPrice: 95, quantity: 1 });
    expect(result.trades[0].funding).toBeCloseTo(0.3, 10);
    expect(result.trades[0].pnl).toBeCloseTo(5.3, 10);
    expect(result.finalPortfolio.equity).toBeCloseTo(1005.3, 10);
    expect(result.sides.short).toMatchObject({ trades: 1, winningTrades: 1 });
    expect(result.sides.long.trades).toBe(0);
  });

  test("4h signals run on 1h candles: next 1h open, every funding event, hourly stops", () => {
    const hourly = flat(16);
    hourly[10] = candle(10, 100, 111, 100, 100);
    const fourHourly = [0, 4, 8, 12].map((hour) =>
      candle(hour, 100, hour === 8 ? 111 : 100, 100, 100, 4),
    );
    const result = runBacktestEngine({
      candles: fourHourly,
      strategy: scripted({ 0: { action: "SELL", reason: "Short", stopLoss: 110 } }),
      config: frictionless,
      futures: {
        executionCandles: hourly,
        fundingRates: new Map([[START, 0], [START + 5 * HOUR, 0.001], [START + 8 * HOUR, 0.001]]),
      },
    });
    expect(result.totalCandles).toBe(4);
    expect(result.trades[0].entryTime).toEqual(new Date(START + 4 * HOUR));
    expect(result.trades[0].exitTime).toEqual(new Date(START + 10 * HOUR));
    expect(result.trades[0]).toMatchObject({ exitReason: "STOP_LOSS", exitPrice: 110 });
    expect(result.trades[0].funding).toBeCloseTo(0.2, 10);
  });

  test("refuses data that could hide funding or candles", () => {
    const strategy = scripted({});
    const fourHourly = [0, 4].map((hour) => candle(hour, 100, 100, 100, 100, 4));
    const test = (candles: Candle[], executionCandles?: Candle[], fundingRates = new Map<number, number>()) =>
      () => runBacktestEngine({ candles, strategy, config: frictionless, futures: { fundingRates, executionCandles } });

    expect(test(fourHourly)).toThrow(/one hour or less/);
    expect(test(fourHourly, flat(7))).toThrow(/without gaps/);
    expect(test(fourHourly, flat(8).filter((_, index) => index !== 5))).toThrow(/without gaps/);
    expect(test(flat(8), undefined, new Map([[START + HOUR / 2, 0.001]]))).toThrow(/inside a candle/);
  });

  for (const seed of [3, 11, 2026]) {
    test(`seed ${seed}: long and short fills equal a paper account replay, and the money adds up`, () => {
      let state = seed;
      const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
      let close = 100;
      const candles = Array.from({ length: 600 }, (_, hour) => {
        const open = close * (1 + (random() < 0.05 ? (random() - 0.5) * 0.08 : 0));
        close = open * (1 + (random() - 0.5) * 0.03);
        return candle(hour, open, Math.max(open, close) * (1 + random() * 0.01), Math.min(open, close) * (1 - random() * 0.01), close);
      });
      const fundingRates = new Map(
        candles.filter((_, hour) => hour % 4 === 0).map(({ openTime }) => [openTime.getTime(), (random() - 0.5) * 0.002]),
      );
      const bothWays: Strategy = {
        name: "Both ways",
        minimumCandles: 3,
        analyze(history, position) {
          const [a, b, c] = history.slice(-3).map((item) => item.close);
          if (c > b && b > a) return { action: "BUY", reason: "Up", stopLoss: position === "FLAT" ? c * 0.97 : undefined };
          if (c < b && b < a) return { action: "SELL", reason: "Down", stopLoss: position === "FLAT" ? c * 1.03 : undefined };
          return { action: "HOLD", reason: "None" };
        },
      };
      const config = { ...defaultBacktestConfig, maxDrawdown: 0.9 };
      const result = runBacktestEngine({ candles, strategy: bothWays, config, futures: { fundingRates } });

      let paper = createPaperAccountState({
        id: "backtest",
        marketType: "USD_M_FUTURES",
        initialCapital: config.initialCapital,
        feeRate: config.feeRate,
        slippageRate: config.slippageRate,
        startTime: candles[0].openTime,
      });
      const fills: PaperTradeDraft[] = [];
      candles.forEach((item, index) => {
        const step = processPaperCandle(
          structuredClone(paper), candles.slice(0, index + 1), item, bothWays,
          fundingRates.get(item.openTime.getTime()), true,
          { riskPerTrade: config.riskPerTrade, maxDailyLoss: config.maxDailyLoss, maxDrawdown: config.maxDrawdown },
        );
        paper = { ...step.account, id: "backtest" };
        fills.push(...step.trades);
        // The database allows one fill of each kind per candle.
        expect(new Set(step.trades.map(({ action }) => action)).size).toBe(step.trades.length);
      });

      expect(fills).toEqual(result.fills.filter(({ reason }) => reason !== "End of backtest"));
      expect(result.sides.long.trades).toBeGreaterThan(5);
      expect(result.sides.short.trades).toBeGreaterThan(5);
      const total = result.trades.reduce((sum, { pnl }) => sum + pnl, 0);
      expect(result.sides.long.pnl + result.sides.short.pnl).toBeCloseTo(total, 8);
      expect(result.finalPortfolio.equity).toBeCloseTo(config.initialCapital + total, 6);
    });
  }
});

describe("EMA Trend Pullback Long/Short", () => {
  /** A trend with waves, so RSI crosses its entry and exit levels. */
  const trend = (drift: number) =>
    Array.from({ length: 700 }, (_, hour) => {
      const price = (at: number) => 1000 * Math.exp(drift * at) * (1 + 0.02 * Math.sin(at / 6));
      const open = price(hour);
      const close = price(hour + 1);
      return candle(hour, open, Math.max(open, close) * 1.002, Math.min(open, close) * 0.998, close);
    });
  const signals = (strategy: Strategy, candles: Candle[], position?: PositionSide) =>
    candles.slice(250).map((_, index) => strategy.analyze(candles.slice(0, 251 + index), position));

  test("equals the long-only strategy while the trend rises", () => {
    const candles = trend(0.0006);
    const both = signals(emaTrendPullbackLongShortStrategy, candles);
    expect(both).toEqual(signals(emaTrendPullbackStrategy, candles));
    expect(both.some(({ action }) => action === "BUY")).toBe(true);
  });

  test("shorts with a stop above the price while the trend falls, then covers", () => {
    const candles = trend(-0.0006);
    const entries = signals(emaTrendPullbackLongShortStrategy, candles).filter(({ action }) => action !== "HOLD");
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every(({ action, stopLoss }) => action === "SELL" && stopLoss! > 0)).toBe(true);

    const result = runBacktestEngine({
      candles,
      strategy: emaTrendPullbackLongShortStrategy,
      config: defaultBacktestConfig,
      futures: { fundingRates: new Map(candles.map(({ openTime }) => [openTime.getTime(), 0])) },
    });
    expect(result.sides.short.trades).toBeGreaterThan(0);
    expect(result.trades.some(({ exitReason }) => exitReason === "STRATEGY_EXIT")).toBe(true);
  });

  test("leaves a short as soon as the trend turns up, whatever RSI says", () => {
    const actions = signals(emaTrendPullbackLongShortStrategy, trend(0.0006), "SHORT");
    expect(actions.every(({ action, stopLoss }) => action === "BUY" && stopLoss === undefined)).toBe(true);
  });
});
