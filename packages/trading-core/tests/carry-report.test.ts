/**
 * What: Tests the Spot-Futures carry description.
 * Why: The arbitrage room must state the stored funding and costs exactly, and say when
 * the history is too short.
 */
import { describe, expect, test } from "vitest";
import { CARRY_ROUND_TRIP_COST, describeCarry } from "../src/index.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date(Date.UTC(2026, 11, 11, 12));

/** One event every `hours`, ending at `last` hours before now. */
function events(count: number, hours: number, rate: (index: number) => number, last = 4) {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(NOW.getTime() - (last + (count - 1 - index) * hours) * HOUR),
    rate: rate(index),
  }));
}

describe("describeCarry", () => {
  test("the round trip pays four fills of fee and slippage", () => {
    expect(CARRY_ROUND_TRIP_COST).toBeCloseTo(2 * (0.001 + 0.0005) + 2 * (0.0005 + 0.0005), 12);
  });

  test("sums funding over each window and halves the result for the money in both markets", () => {
    // 8-hourly for 40 days: 90 events in 30 days (from 4h before now back to 716h), 21 in 7 days.
    const report = describeCarry({ now: NOW, funding: events(120, 8, () => 0.0001), prices: null });
    const [week, month] = report.periods;
    expect(week).toMatchObject({ days: 7, events: 21, positiveShare: 1, complete: true });
    expect(week.funding).toBeCloseTo(0.0021, 12);
    expect(month).toMatchObject({ days: 30, events: 90, complete: true });
    expect(month.funding).toBeCloseTo(0.009, 12);
    expect(month.afterCosts).toBeCloseTo((0.009 - CARRY_ROUND_TRIP_COST) / 2, 12);
    expect(report.intervalHours).toBe(8);
    expect(report.lastFunding?.time.getTime()).toBe(NOW.getTime() - 4 * HOUR);
  });

  test("reads the interval from the events, not from a fixed schedule", () => {
    const report = describeCarry({ now: NOW, funding: events(200, 4, () => -0.0002), prices: null });
    expect(report.intervalHours).toBe(4);
    const [, month] = report.periods;
    expect(month.positiveShare).toBe(0);
    expect(month.funding).toBeLessThan(0);
  });

  test("a history shorter than the window is marked incomplete", () => {
    const report = describeCarry({ now: NOW, funding: events(30, 8, () => 0.0001), prices: null });
    expect(report.periods.map(({ complete }) => complete)).toEqual([true, false]);
  });

  test("ignores events after now and handles no funding", () => {
    const future = [{ time: new Date(NOW.getTime() + HOUR), rate: 0.01 }];
    const report = describeCarry({ now: NOW, funding: future, prices: null });
    expect(report.lastFunding).toBeNull();
    expect(report.intervalHours).toBeNull();
    expect(report.periods[1]).toMatchObject({ events: 0, funding: 0, complete: false });
  });

  test("the basis is the Futures price above Spot", () => {
    const openTime = new Date(NOW.getTime() - DAY);
    const report = describeCarry({ now: NOW, funding: [], prices: { openTime, spot: 100, futures: 100.25 } });
    expect(report.basis?.gap).toBeCloseTo(0.0025, 12);
  });
});
