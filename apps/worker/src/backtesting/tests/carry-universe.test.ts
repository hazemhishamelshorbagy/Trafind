/**
 * What: Tests study 11's per-coin carry and its Spot names.
 * Why: A coin whose history ends early must earn cash for the rest of the block, and A must pay
 * opening and closing once.
 */
import { describe, expect, test } from "vitest";
import { coinProfit, NORMAL, spotNames } from "../carry-universe-study.js";
import type { FundingEvent } from "../funding-carry.js";

const HOUR = 3_600_000;
const YEAR = 365 * 24 * HOUR;
const START = Date.UTC(2025, 0, 1);

/** Events every 8 hours from `from`, `count` of them. */
const events = (from: number, count: number, rate: number): FundingEvent[] =>
  Array.from({ length: count }, (_, index) => [from + index * 8 * HOUR, rate]);

describe("study 11", () => {
  test("Spot names drop a leading 1000", () => {
    expect(spotNames("BTCUSDT")).toEqual(["BTCUSDT"]);
    expect(spotNames("1000PEPEUSDT")).toEqual(["1000PEPEUSDT", "PEPEUSDT"]);
  });

  test("always open collects every rate after the first, less one opening and one closing", () => {
    const end = START + 90 * 8 * HOUR;
    const { profit, openShare } = coinProfit(events(START, 90, 0.0001), START, end, end, "always", NORMAL);
    // The first event's rate is earned by whoever held before it.
    expect(profit).toBeCloseTo((89 * 0.0001 - 2 * NORMAL.costPerChange) / NORMAL.capital, 12);
    expect(openShare).toBe(1);
  });

  test("after a coin's history ends, its money earns cash until the block ends", () => {
    const coinEnd = START + 30 * 8 * HOUR;
    const blockEnd = START + 90 * 8 * HOUR;
    const { profit } = coinProfit(events(START, 90, 0), START, coinEnd, blockEnd, "always", NORMAL);
    const idle = NORMAL.cashRate * ((blockEnd - coinEnd) / YEAR);
    expect(profit).toBeCloseTo(-2 * NORMAL.costPerChange / NORMAL.capital + idle, 12);
  });

  test("a coin without funding in the block earns only cash", () => {
    const end = START + 10 * 24 * HOUR;
    expect(coinProfit([], START, end, end, "pays", NORMAL).profit).toBeCloseTo(NORMAL.cashRate * (10 / 365), 12);
  });
});
