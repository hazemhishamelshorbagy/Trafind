/**
 * What: Tests the study 12 ranking: each coin's side from its own return, at Sunday closes only.
 * Why: The side must use only closes up to the ranking, and a missing close must give no side.
 */
import { expect, test } from "vitest";
import { nullSharpeSpread, rankTimeSeriesMomentum, type Candle } from "../src/index.js";

const DAY = 86_400_000;
// 2024-01-01 is a Monday; day 6 closes on Sunday 2024-01-07.
const days = (closes: number[]): Candle[] =>
  closes.map((close, index) => ({
    openTime: new Date(Date.UTC(2024, 0, 1) + index * DAY),
    closeTime: new Date(Date.UTC(2024, 0, 1) + (index + 1) * DAY - 1),
    open: close, high: close, low: close, close, volume: 1,
  }));

test("each coin takes the side of its own return, at Sunday closes", () => {
  const sides = rankTimeSeriesMomentum(new Map([
    ["UP", days([1, 1, 1, 1, 1, 1, 2, 3])],
    ["DOWN", days([4, 4, 4, 4, 4, 4, 2, 1])],
    ["FLAT", days([5, 5, 5, 5, 5, 5, 5, 5])],
  ]), 3);
  const sunday = Date.UTC(2024, 0, 8) - 1;
  expect([...sides.keys()]).toEqual([sunday]);
  expect(Object.fromEntries(sides.get(sunday)!)).toEqual({ UP: "LONG", DOWN: "SHORT" });
});

test("a coin without the close lookback days before gets no side", () => {
  const sides = rankTimeSeriesMomentum(new Map([["NEW", days([1, 1, 2])]]), 30);
  expect([...sides.values()].every((side) => side.size === 0)).toBe(true);
  expect(() => rankTimeSeriesMomentum(new Map(), 0)).toThrow();
});

test("luck's Sharpe spread is one over the root of the observations", () => {
  expect(nullSharpeSpread(400)).toBeCloseTo(0.05);
  expect(() => nullSharpeSpread(1)).toThrow();
});
