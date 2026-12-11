/**
 * What: Tests forward test 1's pass rules and the comparison of live orders with the replay's.
 * Why: The rules were fixed before the test; a wrong sign or limit would change the decision.
 */
import { describe, expect, test } from "vitest";
import { judgeListingIdea, judgeWeeklyIdea, matchOrders, toWeeks, type OrderFill } from "../forward-test-review.js";

/** 26 weeks of daily values from 8,000 with the given daily changes, repeated. */
const curveOf = (changes: number[]) => {
  const curve = [8000];
  for (let day = 0; day < 26 * 7; day++) {
    curve.push(curve[day] + changes[day % changes.length]);
  }
  return curve;
};
/** Bitcoin moving in a pattern unrelated to the portfolio. */
const bitcoin = Array.from({ length: 26 * 7 + 1 }, (_, day) => 100 + (day % 3 === 0 ? 2 : 0) - (day % 5 === 0 ? 1 : 0));

describe("idea A", () => {
  test("passes a steady profit with enough positions", () => {
    const { checks, verdict } = judgeWeeklyIdea({ capital: 8000, curve: curveOf([20, -5, 10, -8, 15, 3, -2]), bitcoin, positions: 90 });
    expect(checks.filter(({ passed }) => !passed)).toEqual([]);
    expect(verdict).toBe("PASSED");
  });

  test("fails on a loss, and is unclear when only another rule misses", () => {
    expect(judgeWeeklyIdea({ capital: 8000, curve: curveOf([-10, 5]), bitcoin, positions: 90 }).verdict).toBe("FAILED");
    const few = judgeWeeklyIdea({ capital: 8000, curve: curveOf([20, -5, 10, -8, 15, 3, -2]), bitcoin, positions: 59 });
    expect(few.verdict).toBe("UNCLEAR");
    expect(few.checks.find(({ rule }) => rule === 5)?.passed).toBe(false);
  });

  test("a week losing more than 15% misses rule 4", () => {
    const curve = curveOf([20, -5, 10, -8, 15, 3, -2]);
    curve[71] = curve[70] - 1500;
    for (let day = 72; day < curve.length; day++) {
      curve[day] = curve[day - 1] + 30;
    }
    const { checks } = judgeWeeklyIdea({ capital: 8000, curve, bitcoin, positions: 90 });
    expect(checks.find(({ rule }) => rule === 4)?.passed).toBe(false);
  });

  test("moving with Bitcoin misses rule 3", () => {
    const curve = curveOf([20, -5, 10, -8, 15, 3, -2]);
    const { checks } = judgeWeeklyIdea({ capital: 8000, curve, bitcoin: curve.map((value) => value / 80), positions: 90 });
    expect(checks.find(({ rule }) => rule === 3)?.passed).toBe(false);
  });

  test("weeks are counted from the Sunday close before the start", () => {
    expect(toWeeks([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])).toEqual([7, 7]);
  });
});

describe("idea B", () => {
  const positions = (pnls: number[], stopped = 0) => pnls.map((pnl, index) => ({ pnl, stopped: index < stopped }));

  test("passes 20 mostly profitable positions", () => {
    expect(judgeListingIdea(positions([...Array(17).fill(300), -400, -400, -400], 3)).verdict).toBe("PASSED");
  });

  test("too few positions is unclear, never failed", () => {
    expect(judgeListingIdea([]).verdict).toBe("UNCLEAR");
    expect(judgeListingIdea(positions([600])).verdict).toBe("UNCLEAR");
  });

  test("an average loss fails, and one big winner alone misses rule 9", () => {
    expect(judgeListingIdea(positions([...Array(20).fill(-50), 100])).verdict).toBe("FAILED");
    const lucky = judgeListingIdea(positions([5000, ...Array(19).fill(-100)]));
    expect(lucky.checks.find(({ rule }) => rule === 9)?.passed).toBe(false);
    expect(lucky.verdict).toBe("UNCLEAR");
  });

  test("more than a quarter stopped misses rule 10", () => {
    const { checks } = judgeListingIdea(positions([...Array(20).fill(300)], 6));
    expect(checks.find(({ rule }) => rule === 10)?.passed).toBe(false);
  });
});

describe("live and replayed orders", () => {
  const order = (symbol: string, hour: number, action: "BUY" | "SELL", price = 100): OrderFill => ({
    symbol,
    time: Date.UTC(2026, 11, 14, hour),
    action,
    price,
    reason: "test",
  });

  test("the same coin, hour and side match; anything else is listed", () => {
    const match = matchOrders(
      [order("BTCUSDT", 0, "BUY", 100.1), order("ETHUSDT", 0, "SELL"), order("SOLUSDT", 5, "BUY")],
      [order("BTCUSDT", 0, "BUY", 100), order("ETHUSDT", 1, "SELL"), order("XRPUSDT", 0, "SELL")],
    );
    expect(match.matched).toBe(1);
    expect(match.largestPriceGap).toBeCloseTo(0.001);
    expect(match.onlyLive.map(({ symbol }) => symbol)).toEqual(["ETHUSDT", "SOLUSDT"]);
    expect(match.onlyReplay.map(({ symbol }) => symbol)).toEqual(["ETHUSDT", "XRPUSDT"]);
  });
});
