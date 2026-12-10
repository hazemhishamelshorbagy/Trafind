import { describe, expect, test } from "vitest";
import type { Candle } from "../src/backtesting/backtest.types.js";
import {
  calculatePositioning,
  rankAgainstPast,
  type Positioning,
} from "../src/indicators/futures-positioning.js";
import {
  createFlushReversalStrategy,
  createFundingFadeStrategy,
  createOpenInterestBreakoutStrategy,
} from "../src/strategies/positioning.strategy.js";

const HOUR = 3_600_000;

function toCandles(closes: number[]): Candle[] {
  return closes.map((close, index) => ({
    openTime: new Date(index * HOUR),
    closeTime: new Date((index + 1) * HOUR - 1),
    open: closes[index - 1] ?? close,
    high: Math.max(closes[index - 1] ?? close, close) + 0.1,
    low: Math.min(closes[index - 1] ?? close, close) - 0.1,
    close,
    volume: 1,
  }));
}

/** The same ranks at the close of the last candle only. */
const atEnd = (closes: number[], positioning: Positioning) => new Map([[closes.length * HOUR, positioning]]);
const mirror = (closes: number[]) => closes.map((close) => 200 - close);

describe("ranks", () => {
  test("compare each value with those before it, and equal ones count half", () => {
    expect(rankAgainstPast([1, 2, 3, 4], 3)).toEqual([undefined, undefined, undefined, 1]);
    expect(rankAgainstPast([5, 5, 5, 5], 3)[3]).toBe(0.5);
    expect(rankAgainstPast([1, undefined, 3, 2], 3)[3]).toBeUndefined();
    const withOneGap = [...Array.from({ length: 9 }, (_, index) => index), undefined, 4];
    expect(rankAgainstPast(withOneGap, 10)[10]).toBeCloseTo(4.5 / 9);
  });

  test("never use a value that was not public at the decision", () => {
    const hours = 60;
    const settings = { fundingHours: 8, changeHours: 4, rankHours: 20 };
    const funding = new Map(Array.from({ length: hours + 1 }, (_, hour) => [hour * HOUR, Math.sin(hour)]));
    const interest = new Map(Array.from({ length: hours + 1 }, (_, hour) => [hour * HOUR, 100 + Math.cos(hour * 2)]));
    const run = () => calculatePositioning(funding, interest, new Date(0), new Date(hours * HOUR), settings);
    const before = run();
    const decision = 45;
    for (let hour = decision; hour <= hours; hour++) {
      funding.set(hour * HOUR, 999);
      interest.set(hour * HOUR, 9999);
    }
    const after = run();
    expect(before.get(decision * HOUR)!.fundingRank).toBeDefined();
    expect(before.get(decision * HOUR)!.openInterestRank).toBeDefined();
    for (let hour = 0; hour <= decision; hour++) {
      expect(after.get(hour * HOUR)).toEqual(before.get(hour * HOUR));
    }
    expect(after.get((decision + 1) * HOUR)).not.toEqual(before.get((decision + 1) * HOUR));
  });
});

describe("funding fade", () => {
  const turnedUp = [...Array.from({ length: 40 }, (_, index) => 120 - index * 0.5), 106];
  const analyze = (closes: number[], fundingRank: number | undefined, position?: "LONG" | "SHORT") =>
    createFundingFadeStrategy(atEnd(closes, { fundingRank }), 20, 0.1).analyze(toCandles(closes), position);

  test("joins the unpopular side when the price turns", () => {
    expect(analyze(turnedUp, 0.1)).toMatchObject({ action: "BUY", stopLoss: expect.any(Number) });
    expect(analyze(mirror(turnedUp), 0.9)).toMatchObject({ action: "SELL", stopLoss: expect.any(Number) });
    for (const rank of [0.11, 0.9, undefined]) {
      expect(analyze(turnedUp, rank).action).toBe("HOLD");
    }
    expect(analyze(turnedUp.slice(0, -1), 0.05).action).toBe("HOLD");
    expect(analyze([...turnedUp, 107], 0.05).action).toBe("HOLD");
  });

  test("leaves when funding is normal, and waits while it is unknown", () => {
    expect(analyze(turnedUp, 0.5, "LONG")).toEqual({ action: "SELL", reason: "Funding is back to normal" });
    expect(analyze(turnedUp, 0.5, "SHORT")).toEqual({ action: "BUY", reason: "Funding is back to normal" });
    expect(analyze(turnedUp, 0.4, "LONG").action).toBe("HOLD");
    expect(analyze(turnedUp, undefined, "LONG").action).toBe("HOLD");
  });
});

test("open interest breakout filters entries but never exits", () => {
  const up = [...Array.from({ length: 70 }, () => 100), 103];
  const analyze = (closes: number[], openInterestRank: number | undefined, position?: "LONG" | "SHORT") =>
    createOpenInterestBreakoutStrategy(atEnd(closes, { openInterestRank }), 55, 20, 0.3).analyze(
      toCandles(closes),
      position,
    );
  expect(analyze(up, 0.7).action).toBe("BUY");
  expect(analyze(mirror(up), 0.7).action).toBe("SELL");
  expect(analyze(up, 0.69).action).toBe("HOLD");
  expect(analyze(up, undefined).action).toBe("HOLD");
  expect(analyze(up, undefined, "SHORT").action).toBe("BUY");
});

describe("flush reversal", () => {
  const flushed = [...Array.from({ length: 60 }, () => 120), ...Array.from({ length: 20 }, (_, index) => 119 - index), 102];
  const analyze = (closes: number[], openInterestRank: number | undefined, position?: "LONG" | "SHORT") =>
    createFlushReversalStrategy(atEnd(closes, { openInterestRank }), 50, 24, 0.1).analyze(toCandles(closes), position);

  test("trades against a move that closed positions, once it turns", () => {
    expect(analyze(flushed, 0.1)).toMatchObject({ action: "BUY", stopLoss: expect.any(Number) });
    expect(analyze(mirror(flushed), 0.1)).toMatchObject({ action: "SELL", stopLoss: expect.any(Number) });
    expect(analyze(flushed, 0.11).action).toBe("HOLD");
    expect(analyze(flushed, undefined).action).toBe("HOLD");
    expect(analyze([...flushed.slice(0, -1), 99], 0.05).action).toBe("HOLD");
  });

  test("leaves at the average, even when open interest is unknown", () => {
    expect(analyze([...flushed, 118], undefined, "LONG").action).toBe("SELL");
    expect(analyze(flushed, undefined, "LONG").action).toBe("HOLD");
    expect(analyze(flushed, undefined, "SHORT").action).toBe("BUY");
  });
});
