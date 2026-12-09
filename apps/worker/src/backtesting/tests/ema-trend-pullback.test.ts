import { describe, it, expect } from "vitest";
import { calculateCandleATR } from "../../quantative/atr.js";
import { emaTrendPullbackStrategy } from "../strategies/ema-trend-pullback.strategy.js";
import type { Candle } from "../backtest.types.js";

function createCandles(closes: number[]): Candle[] {
  return closes.map((close, index) => ({
    openTime: new Date(index * 60 * 60 * 1000),
    closeTime: new Date((index + 1) * 60 * 60 * 1000),
    open: close,
    high: close * 1.002,
    low: close * 0.998,
    close,
    volume: 1,
  }));
}

describe("emaTrendPullbackStrategy", () => {
  it("generates BUY signal with stopLoss after pullback", () => {
    const risingPrices = Array.from({ length: 250 }, (_, index) => 100 * 1.003 ** index);
    const pullbackPrices = [...risingPrices];
    let price = pullbackPrices[pullbackPrices.length - 1];
    for (let index = 0; index < 15; index++) {
      price *= 0.996;
      pullbackPrices.push(price);
    }
    for (let index = 0; index < 3; index++) {
      price *= 1.004;
      pullbackPrices.push(price);
    }

    const entryCandles = createCandles(pullbackPrices);
    const entrySignal = emaTrendPullbackStrategy.analyze(entryCandles);
    const currentATR = calculateCandleATR(entryCandles, 14).at(-1)!;

    expect(entrySignal.action).toBe("BUY");
    expect(entrySignal.stopLoss).toBe(entryCandles[entryCandles.length - 1].close - 2 * currentATR);
  });

  it("returns HOLD when not enough candles for warmup", () => {
    const risingPrices = Array.from({ length: 250 }, (_, index) => 100 * 1.003 ** index);
    expect(
      emaTrendPullbackStrategy.analyze(createCandles(risingPrices.slice(0, 199))).action
    ).toBe("HOLD");
  });

  it("returns SELL when fast EMA below slow EMA", () => {
    const risingPrices = Array.from({ length: 250 }, (_, index) => 100 * 1.003 ** index);
    expect(emaTrendPullbackStrategy.analyze(createCandles(risingPrices)).action).toBe("SELL");
  });

  it("returns SELL when prices are falling", () => {
    const fallingPrices = Array.from({ length: 250 }, (_, index) => 100 * 0.997 ** index);
    expect(emaTrendPullbackStrategy.analyze(createCandles(fallingPrices)).action).toBe("SELL");
  });
});