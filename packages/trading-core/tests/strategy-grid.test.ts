/**
 * What: Tests the grid generator: order, neighbours, refused points, and Spot specs without shorts.
 * Why: Discovery batches are only reproducible if the same grid always gives the same ideas.
 */
import { describe, expect, test } from "vitest";
import { expandGrid, findTemplate, STRATEGY_TEMPLATES, validateStrategySpec } from "../src/index.js";

describe("expandGrid", () => {
  test("gives every combination in a fixed order, with neighbours one step away", () => {
    const { points, refused } = expandGrid(findTemplate("ema-trend-4h"), { fast: [10, 20], slow: [40, 80, 120], atrMultiple: [2] }, "USD_M_FUTURES");
    expect(refused).toEqual([]);
    expect(points.map(({ label }) => label)).toEqual([
      "ema-trend-4h fast=10 slow=40 atrMultiple=2",
      "ema-trend-4h fast=10 slow=80 atrMultiple=2",
      "ema-trend-4h fast=10 slow=120 atrMultiple=2",
      "ema-trend-4h fast=20 slow=40 atrMultiple=2",
      "ema-trend-4h fast=20 slow=80 atrMultiple=2",
      "ema-trend-4h fast=20 slow=120 atrMultiple=2",
    ]);
    expect([...points[1].neighbours].sort()).toEqual([
      "ema-trend-4h fast=10 slow=120 atrMultiple=2",
      "ema-trend-4h fast=10 slow=40 atrMultiple=2",
      "ema-trend-4h fast=20 slow=80 atrMultiple=2",
    ]);
    expect(expandGrid(findTemplate("ema-trend-4h"), { fast: [10, 20], slow: [40, 80, 120], atrMultiple: [2] }, "USD_M_FUTURES")).toEqual({ points, refused });
  });

  test("keeps refused points apart, with their reasons, and never links to them", () => {
    // A stop of 95% is outside the allowed range.
    const { points, refused } = expandGrid(findTemplate("own-trend-weekly"), { days: [14, 21], stopPercent: [0.5, 0.95] }, "USD_M_FUTURES");
    expect(points).toHaveLength(2);
    expect(refused.map(({ label }) => label)).toEqual(["own-trend-weekly days=14 stopPercent=0.95", "own-trend-weekly days=21 stopPercent=0.95"]);
    expect(refused[0].problems.join()).toContain("stop.percent");
    expect(points.flatMap(({ neighbours }) => neighbours).some((label) => label.includes("0.95"))).toBe(false);
  });

  test("refuses a grid that does not match the template", () => {
    const template = findTemplate("rsi-reversion-4h");
    expect(() => expandGrid(template, { low: [25] }, "USD_M_FUTURES")).toThrow("takes exactly");
    expect(() => expandGrid(template, { low: [30, 25], atrMultiple: [2] }, "USD_M_FUTURES")).toThrow("increasing order");
  });

  test.each(STRATEGY_TEMPLATES.map(({ name }) => name))("%s builds valid Spot specs without shorts", (name) => {
    const template = findTemplate(name);
    const values = Object.fromEntries(template.parameters.map((parameter) => [parameter, { days: 21, stopPercent: 0.2, fast: 10, slow: 40, atrMultiple: 2, low: 25 }[parameter]!]));
    const spec = template.build(values, "SPOT");
    expect(spec.short).toBeUndefined();
    expect(validateStrategySpec(spec, "SPOT")).toEqual([]);
  });
});
