import { describe, expect, test } from "vitest";
import { defaultBacktestConfig, TAKER_FEE_RATES } from "../src/backtesting/backtest.config.js";
import { backtestRiskConfig, END_OF_BACKTEST_REASON, runBacktestEngine } from "../src/backtesting/backtest-engine.js";
import type { Candle } from "../src/backtesting/backtest.types.js";
import { createPaperAccountState, processPaperCandle, type PaperTradeDraft } from "../src/paper/paper-trading.engine.js";
import { aggregateCandles, getRequiredHourlyCandles, selectStrategyStep } from "../src/paper/signal-candles.js";
import { createEmaCrossStrategy, emaCrossStrategy } from "../src/strategies/trend-following.strategy.js";

const HOUR = 3_600_000;
const START = Date.UTC(2026, 0, 1);

function hourly(count: number): Candle[] {
  let close = 100;
  let seed = 11;
  return Array.from({ length: count }, (_, index) => {
    seed = (seed * 48271) % 2147483647;
    const open = close;
    close = open * (1 + (seed / 2147483647 - 0.5) * 0.02 + Math.sin(index / 60) * 0.004);
    return {
      openTime: new Date(START + index * HOUR),
      closeTime: new Date(START + (index + 1) * HOUR - 1),
      open,
      high: Math.max(open, close) * 1.002,
      low: Math.min(open, close) * 0.998,
      close,
      volume: index + 1,
    };
  });
}

describe("aggregateCandles", () => {
  test("joins four hours, aligned to UTC", () => {
    const hours = hourly(4);
    expect(aggregateCandles(hours, "4h")).toEqual([
      {
        openTime: hours[0].openTime,
        closeTime: hours[3].closeTime,
        open: hours[0].open,
        high: Math.max(...hours.map(({ high }) => high)),
        low: Math.min(...hours.map(({ low }) => low)),
        close: hours[3].close,
        volume: 10,
      },
    ]);
  });

  test("leaves out candles that are unfinished, cut off, or have a missing hour", () => {
    const hours = hourly(19);
    const opens = (candles: Candle[]) =>
      aggregateCandles(candles, "4h").map(({ openTime }) => (openTime.getTime() - START) / HOUR);
    expect(opens(hours)).toEqual([0, 4, 8, 12]);
    expect(opens(hours.slice(1))).toEqual([4, 8, 12]);
    expect(opens(hours.filter((_, index) => index !== 5))).toEqual([0, 8, 12]);
    expect(opens(hours.filter((_, index) => index !== 8))).toEqual([0, 4, 12]);
  });
});

test("a 4h strategy needs four times its history in hourly candles", () => {
  expect(getRequiredHourlyCandles(emaCrossStrategy, "4h")).toBe(2000);
  expect(getRequiredHourlyCandles(emaCrossStrategy, "1h")).toBe(500);
  expect(() => getRequiredHourlyCandles(emaCrossStrategy, "15m")).toThrow();
});

test("a 4h paper account trades exactly like its backtest, however its hours are batched", () => {
  const strategy = createEmaCrossStrategy(5, 20);
  const hours = hourly(3000);
  const required = getRequiredHourlyCandles(strategy, "4h");
  const config = { ...defaultBacktestConfig, feeRate: TAKER_FEE_RATES.USD_M_FUTURES, maxDrawdown: 0.9 };
  const fundingRates = new Map(
    hours.filter((_, index) => index % 8 === 0).map(({ openTime }) => [openTime.getTime(), 0.0001]),
  );
  const backtest = runBacktestEngine({
    candles: aggregateCandles(hours, "4h"),
    warmupCandles: required / 4,
    strategy,
    config,
    futures: { fundingRates, executionCandles: hours.slice(required) },
  });
  const expected = backtest.fills.filter(({ reason }) => reason !== END_OF_BACKTEST_REASON);
  expect(backtest.sides.long.trades).toBeGreaterThan(3);
  expect(backtest.sides.short.trades).toBeGreaterThan(3);

  for (const batch of [1, 3, 7, 3000]) {
    let state = createPaperAccountState({
      id: "backtest",
      marketType: "USD_M_FUTURES",
      initialCapital: config.initialCapital,
      feeRate: config.feeRate,
      slippageRate: config.slippageRate,
      startTime: hours[required].openTime,
    });
    const fills: PaperTradeDraft[] = [];
    for (let start = required; start < hours.length; start += batch) {
      // Like the worker: only the required history before the first new hour is loaded.
      const loaded = hours.slice(start - required, start + batch);
      const signalCandles = aggregateCandles(loaded, "4h");
      for (const candle of loaded.slice(required)) {
        const index = signalCandles.findIndex(
          ({ closeTime }) => closeTime.getTime() === candle.closeTime.getTime(),
        );
        const step = selectStrategyStep(strategy, signalCandles, index < 0 ? undefined : index);
        const result = processPaperCandle(
          state,
          step.history,
          candle,
          step.strategy,
          fundingRates.get(candle.openTime.getTime()),
          true,
          backtestRiskConfig(config),
        );
        state = { ...result.account, id: state.id, lastProcessedOpenTime: candle.openTime };
        fills.push(...result.trades);
      }
    }
    expect(fills).toEqual(expected);
  }
});
