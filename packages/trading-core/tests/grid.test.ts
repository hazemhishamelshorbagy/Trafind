/**
 * What: Tests grid accounts in the shared engine: the start, fills that need the price to pass
 * through a level, the adverse-first order inside a minute, stops, the winning edge, short
 * grids, funding, and liquidation at 3x.
 * Why: Study 9 judges a grid with these fills, and a later paper account must use the same ones.
 */
import { describe, expect, test } from "vitest";
import type { Candle, GridPlan, Strategy } from "../src/backtesting/backtest.types.js";
import { runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import {
  createPaperAccountState,
  GRID_BUY_REASON,
  GRID_EDGE_REASON,
  GRID_SELL_REASON,
  GRID_START_REASON,
  GRID_STOP_REASON,
  LIQUIDATION_REASON,
  processPaperCandle,
  type PaperAccountState,
} from "../src/paper/paper-trading.engine.js";
import { createGridStrategy } from "../src/strategies/grid.strategy.js";

const MINUTE = 60_000;
const DAY = 86_400_000;
const START = Date.UTC(2025, 0, 1, 1, 0);
const NO_LIMITS = { riskPerTrade: 0.01, maxDailyLoss: 1, maxDrawdown: 1 };
const hold: Strategy = { name: "Hold", minimumCandles: 0, analyze: () => ({ action: "HOLD", reason: "Hold" }) };

const LONG: GridPlan = { side: "LONG", reference: 100, lower: 92, upper: 108, steps: 4, stopLoss: 90 };
const SHORT: GridPlan = { side: "SHORT", reference: 100, lower: 92, upper: 108, steps: 4, stopLoss: 111 };
/** A step's quantity: 99% of equity over the prices the steps open at (two at 100, then the levels). */
const LONG_STEP = 990 / (100 + 100 + 92 + 96);
const SHORT_STEP = 990 / (100 + 100 + 104 + 108);

/** Fills as [action, price, quantity rounded to 9 places, reason]. */
const brief = (trades: { action: string; executionPrice: number; quantity: number; reason: string }[]) =>
  trades.map(({ action, executionPrice, quantity, reason }) => [action, executionPrice, +quantity.toFixed(9), reason]);
const q = (value: number) => +value.toFixed(9);

const minute = (index: number, open: number, high: number, low: number, close: number): Candle => ({
  openTime: new Date(START + index * MINUTE),
  closeTime: new Date(START + (index + 1) * MINUTE - 1),
  open,
  high,
  low,
  close,
  volume: 1,
});

function account(plan: GridPlan, leverage = 1): PaperAccountState {
  return {
    ...createPaperAccountState({
      id: "grid",
      marketType: "USD_M_FUTURES",
      initialCapital: 1000,
      feeRate: 0.0005,
      slippageRate: 0,
      leverage,
      startTime: new Date(START),
      grid: { makerFeeRate: 0.0002 },
    }),
    pendingGrid: plan,
  };
}

/** Runs the candles in order and returns every result. */
function run(state: PaperAccountState, candles: Candle[], funding: (candle: Candle) => number | undefined = () => undefined) {
  const results = [];
  for (const candle of candles) {
    const result = processPaperCandle(state, [], candle, hold, funding(candle), true, NO_LIMITS);
    results.push(result);
    state = { ...result.account, id: state.id };
  }
  return { state, results, trades: results.flatMap(({ trades }) => trades) };
}

describe("long grid", () => {
  test("starts by buying the steps above the reference at the open, with the market fee", () => {
    const { state, trades, results } = run(account(LONG), [minute(0, 100, 100.5, 99.5, 100)]);
    expect(results[0].grid).toEqual({ started: LONG });
    expect(brief(trades)).toEqual([["BUY", 100, q(2 * LONG_STEP), GRID_START_REASON]]);
    expect(trades[0].fee).toBeCloseTo(200 * LONG_STEP * 0.0005, 12);
    expect(state.assetQuantity).toBeCloseTo(2 * LONG_STEP, 12);
    expect(state.grid?.held).toEqual([false, false, true, true]);
    expect(state.grid?.levels).toEqual([92, 96, 100, 104, 108]);
    expect(state.stopLossPrice).toBe(90);
  });

  test("buys a level the price passes through, and sells it back one level up only from the next minute", () => {
    const { state, trades } = run(account(LONG), [
      minute(0, 100, 100, 100, 100),
      minute(1, 100, 101, 95, 97),
      minute(2, 97, 101, 97, 100.5),
    ]);
    expect(brief(trades.slice(1))).toEqual([
      ["BUY", 96, q(LONG_STEP), GRID_BUY_REASON],
      ["SELL", 100, q(LONG_STEP), GRID_SELL_REASON],
    ]);
    expect(trades[1].fee).toBeCloseTo(96 * LONG_STEP * 0.0002, 12);
    expect(state.assetQuantity).toBeCloseTo(2 * LONG_STEP, 12);
    expect(state.grid?.held).toEqual([false, false, true, true]);
  });

  test("a touch does not fill", () => {
    const { trades } = run(account(LONG), [minute(0, 100, 100, 100, 100), minute(1, 100, 100, 96, 99)]);
    expect(trades).toHaveLength(1);
  });

  test("a round trip makes the step less the costs, and frees its margin", () => {
    const { state } = run(account(LONG), [
      minute(0, 100, 100, 100, 100),
      minute(1, 100, 100, 95, 97),
      minute(2, 97, 101, 97, 100),
    ]);
    const fees = LONG_STEP * (200 * 0.0005 + 96 * 0.0002 + 100 * 0.0002);
    // The margin is one pool: the part closed frees its share at the average price.
    expect(state.isolatedMargin).toBeCloseTo(((200 + 96) * LONG_STEP * 2) / 3, 9);
    expect(state.equity).toBeCloseTo(1000 + 4 * LONG_STEP - fees, 9);
  });

  test("against the grid first: buys down to the stop, then the stop, and nothing above", () => {
    const { state, trades, results } = run(account(LONG), [
      minute(0, 100, 100, 100, 100),
      minute(1, 100, 105, 89, 95),
    ]);
    expect(brief(trades.slice(1))).toEqual([
      ["BUY", 96, q(LONG_STEP), GRID_BUY_REASON],
      ["BUY", 92, q(LONG_STEP), GRID_BUY_REASON],
      ["SELL", 90, q(4 * LONG_STEP), GRID_STOP_REASON],
    ]);
    expect(results[1].grid).toEqual({ ended: GRID_STOP_REASON });
    expect(state.assetQuantity).toBe(0);
    expect(state.grid).toBeUndefined();
    expect(state.stopLossPrice).toBeNull();
    expect(state.cash).toBeCloseTo(state.equity, 9);
  });

  test("a stop the open has passed fills at the open", () => {
    const { trades } = run(account(LONG), [minute(0, 100, 100, 100, 100), minute(1, 88, 89, 87, 88)]);
    expect(brief(trades).at(-1)).toEqual(["SELL", 88, q(4 * LONG_STEP), GRID_STOP_REASON]);
  });

  test("a close above the range ends the grid at the next open", () => {
    const { state, trades, results } = run(account(LONG), [
      minute(0, 100, 100, 100, 100),
      minute(1, 100, 109.5, 100, 109),
      minute(2, 109, 110, 108, 109),
    ]);
    expect(trades.slice(1).map(({ executionPrice, reason }) => [executionPrice, reason])).toEqual([
      [104, GRID_SELL_REASON],
      [108, GRID_SELL_REASON],
    ]);
    expect(results[1].account.grid?.ending).toBe(true);
    expect(results[2].grid).toEqual({ ended: GRID_EDGE_REASON });
    expect(state.grid).toBeUndefined();
  });

  test("a new grid waits until none runs", () => {
    const first = run(account(LONG), [minute(0, 100, 100, 100, 100)]).state;
    const { state, results } = run({ ...first, pendingGrid: { ...LONG, reference: 101 } }, [minute(1, 100, 100, 100, 100)]);
    expect(results[0].grid).toBeUndefined();
    expect(state.grid?.levels[0]).toBe(92);
  });

  test("pays funding on what the grid holds", () => {
    const { trades } = run(account(LONG), [minute(0, 100, 100, 100, 100), minute(1, 100, 100, 100, 100)], (candle) =>
      candle.openTime.getTime() === START + MINUTE ? 0.001 : undefined,
    );
    expect(trades.at(-1)?.action).toBe("FUNDING");
    expect(trades.at(-1)?.fundingAmount).toBeCloseTo(-2 * LONG_STEP * 100 * 0.001, 12);
  });
});

describe("short grid", () => {
  test("starts by selling the steps below the reference and mirrors the long grid", () => {
    const { state, trades } = run(account(SHORT), [
      minute(0, 100, 100, 100, 100),
      minute(1, 100, 105, 99, 103),
      minute(2, 103, 103, 95, 97),
    ]);
    expect(brief(trades)).toEqual([
      ["SELL", 100, q(2 * SHORT_STEP), GRID_START_REASON],
      ["SELL", 104, q(SHORT_STEP), GRID_SELL_REASON],
      ["BUY", 100, q(SHORT_STEP), GRID_BUY_REASON],
      ["BUY", 96, q(SHORT_STEP), GRID_BUY_REASON],
    ]);
    expect(state.assetQuantity).toBeCloseTo(-SHORT_STEP, 12);
    expect(state.grid?.held).toEqual([true, false, false, false]);
  });

  test("stops above the range", () => {
    const { trades, state } = run(account(SHORT), [minute(0, 100, 100, 100, 100), minute(1, 100, 112, 99, 110)]);
    // Both steps above fill on the way up: the sizing leaves cash for them.
    expect(brief(trades).at(-1)).toEqual(["BUY", 111, q(4 * SHORT_STEP), GRID_STOP_REASON]);
    expect(state.grid).toBeUndefined();
  });
});

describe("leverage", () => {
  test("only grid accounts may use more than 1x, and at most 3x", () => {
    const plain = { ...createPaperAccountState({ id: "a", marketType: "USD_M_FUTURES", initialCapital: 1000, feeRate: 0, slippageRate: 0, leverage: 3, startTime: new Date(START) }) };
    expect(() => processPaperCandle(plain, [], minute(0, 100, 100, 100, 100), hold)).toThrow("1x leverage");
    expect(() => run(account(LONG, 4), [minute(0, 100, 100, 100, 100)])).toThrow("1x to 3x");
  });

  test("3x sizes each step at three times the equity and holds a third of it as margin", () => {
    const { state } = run(account(LONG, 3), [minute(0, 100, 100, 100, 100)]);
    expect(state.assetQuantity).toBeCloseTo(6 * LONG_STEP, 12);
    expect(state.isolatedMargin).toBeCloseTo(200 * LONG_STEP, 9);
  });

  test("a long at 3x is liquidated at the maintenance-margin price before a farther stop", () => {
    const { trades, state, results } = run(account({ ...LONG, stopLoss: 1 }, 3), [
      minute(0, 100, 100, 100, 100),
      minute(1, 100, 100, 50, 60),
    ]);
    const average = (100 + 100 + 96 + 92) / 4;
    const liquidation = (average * (1 - 1 / 3 + 0.005)) / (1 - 0.005);
    expect(brief(trades).at(-1)?.slice(0, 1)).toEqual(["SELL"]);
    expect(trades.at(-1)?.quantity).toBeCloseTo(12 * LONG_STEP, 9);
    expect(trades.at(-1)?.reason).toBe(LIQUIDATION_REASON);
    expect(trades.at(-1)?.executionPrice).toBeCloseTo(liquidation, 9);
    expect(results[1].grid).toEqual({ ended: LIQUIDATION_REASON });
    // Isolated margin caps the loss: what is left is the margin's last 0.5% or so.
    expect(state.equity).toBeGreaterThan(0);
    expect(state.equity).toBeLessThan(1000 - 0.9 * 1000);
  });

  test("a short at 3x is liquidated where its margin runs out", () => {
    const { trades } = run(account({ ...SHORT, stopLoss: 200 }, 3), [
      minute(0, 100, 100, 100, 100),
      minute(1, 100, 100, 100, 100),
      minute(2, 100, 140, 100, 140),
    ]);
    // Sells at 104 and 108 on the way up change the average and the margin first.
    const quantity = 12 * SHORT_STEP;
    const average = (100 + 100 + 104 + 108) / 4;
    const margin = (average * quantity) / 3;
    expect(trades.at(-1)?.quantity).toBeCloseTo(quantity, 9);
    expect(trades.at(-1)?.reason).toBe(LIQUIDATION_REASON);
    expect(trades.at(-1)?.executionPrice).toBeCloseTo((average + margin / quantity) / 1.005, 9);
  });
});

describe("study 9 strategy and backtest", () => {
  const day = (index: number, close: number): Candle => ({
    openTime: new Date(Date.UTC(2025, 0, 1) + index * DAY),
    closeTime: new Date(Date.UTC(2025, 0, 1) + (index + 1) * DAY - 1),
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  });

  test("long above the 50-day average, short otherwise, ±8% in 20 steps and the stop 2.8% beyond", () => {
    const strategy = createGridStrategy();
    const rising = Array.from({ length: 50 }, (_, index) => day(index, 50 + index));
    const long = strategy.analyze(rising).grid;
    expect(long).toMatchObject({ side: "LONG", reference: 99, steps: 20 });
    expect(long?.lower).toBeCloseTo(91.08, 9);
    expect(long?.upper).toBeCloseTo(106.92, 9);
    expect(long?.stopLoss).toBeCloseTo(91.08 * 0.972, 9);
    const short = strategy.analyze([...rising].reverse().map((candle, index) => ({ ...candle, openTime: rising[index].openTime }))).grid;
    expect(short?.side).toBe("SHORT");
    expect(short?.stopLoss).toBeCloseTo(50 * 1.08 * 1.028, 9);
    expect(strategy.analyze(rising.slice(1)).grid).toBeUndefined();
  });

  test("a backtest starts a grid at the minute after a day closes and reports each grid", () => {
    const days = Array.from({ length: 4 }, (_, index) => day(index, 100));
    const minutes: Candle[] = [];
    for (let time = days[2].openTime.getTime(); time <= days[3].closeTime.getTime(); time += MINUTE) {
      const up = (time / MINUTE) % 2 === 0;
      minutes.push({ openTime: new Date(time), closeTime: new Date(time + MINUTE - 1), open: 100, high: up ? 101.6 : 100, low: up ? 100 : 99, close: 100, volume: 1 });
    }
    const funding = new Map(minutes.filter(({ openTime }) => openTime.getTime() % (8 * 3_600_000) === 0).map(({ openTime }) => [openTime.getTime(), 0]));
    const result = runBacktestEngine({
      candles: days,
      warmupCandles: 2,
      strategy: createGridStrategy({ averageDays: 2, width: 0.08, steps: 20, stopBeyond: 0.028 }),
      config: { initialCapital: 1000, feeRate: 0.0005, slippageRate: 0, riskPerTrade: 0.01, maxOpenPositions: 1, maxDailyLoss: 1, maxDrawdown: 1 },
      futures: { fundingRates: funding, executionCandles: minutes, grid: { leverage: 1, makerFeeRate: 0.0002 } },
    });
    expect(result.grids).toHaveLength(1);
    expect(result.grids?.[0]).toMatchObject({ side: "SHORT", startedAt: days[3].openTime, endReason: "End of backtest", equityBefore: 1000 });
    expect(result.grids?.[0].equityAfter).toBeGreaterThan(1000);
  });
});
