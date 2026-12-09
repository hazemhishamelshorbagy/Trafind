/**
 * What: Tests the market description and its unusual events.
 * Why: The report must state what the stored numbers show, and nothing from a gap.
 */
import { describe, expect, test } from "vitest";
import { describeMarket, MARKET_REPORT_CANDLES, type MarketReportInput } from "../src/index.js";

const HOUR = 3_600_000;
const START = Date.UTC(2026, 0, 1);
const END = START + (MARKET_REPORT_CANDLES - 1) * HOUR;

function candles(price: (hour: number) => number, count = MARKET_REPORT_CANDLES) {
  return Array.from({ length: count }, (_, hour) => ({
    openTime: new Date(START + hour * HOUR),
    closeTime: new Date(START + (hour + 1) * HOUR - 1),
    close: price(hour),
  }));
}

/** Small steady swings around a level. */
const flat = (hour: number) => 100 + (hour % 2);
const last24 = (hour: number) => Math.max(0, hour - (MARKET_REPORT_CANDLES - 25));

function report(change: Partial<MarketReportInput> = {}) {
  return describeMarket({
    candles: candles(flat),
    openInterest: [],
    fundingRate: 0.0001,
    premium: -0.0004,
    ...change,
  });
}

const contracts = (before: number, now: number, hours = 24) => [
  { time: new Date(END - hours * HOUR), amount: before },
  { time: new Date(END), amount: now },
];

describe("describeMarket", () => {
  test("a quiet market has no events", () => {
    const result = report()!;
    expect(result).toMatchObject({ movement: "normal", changePercent: 0, events: [] });
    expect(result.openInterestChangePercent).toBeNull();
    expect(result.fundingPercent).toBeCloseTo(0.01);
    expect(result.premiumPercent).toBeCloseTo(-0.04);
  });

  test("finds the direction", () => {
    expect(report({ candles: candles((hour) => 100 + hour) })!.direction).toBe("rising");
    expect(report({ candles: candles((hour) => 2000 - hour) })!.direction).toBe("falling");
    // A long rise with a sharp fall at the end is neither.
    expect(
      report({ candles: candles((hour) => 100 + hour - last24(hour) * 4) })!.direction,
    ).toBe("unclear");
  });

  test("compares the last day with the month before it", () => {
    const wild = report({ candles: candles((hour) => (last24(hour) ? 100 + (hour % 2) * 3 : flat(hour))) })!;
    expect(wild.movement).toBe("volatile");
    expect(wild.events).toContain("volatile");
    const quiet = candles((hour) => (last24(hour) ? 100 : flat(hour)));
    expect(report({ candles: quiet })!.movement).toBe("calm");
  });

  test("names new positions by what the price did", () => {
    const falling = candles((hour) => flat(hour) - last24(hour) * 0.15);
    const rising = candles((hour) => flat(hour) + last24(hour) * 0.15);
    const openInterest = contracts(100, 112);
    expect(report({ candles: falling, openInterest })!.events).toContain("new-positions-while-falling");
    expect(report({ candles: rising, openInterest })!.events).toContain("new-positions-while-rising");
    expect(report({ openInterest })!.events).toEqual([]);
    expect(report({ openInterest: contracts(100, 88) })!.events).toEqual(["positions-closing"]);
  });

  test("says who pays unusually high funding", () => {
    expect(report({ fundingRate: 0.0006 })!.events).toEqual(["crowded-buyers"]);
    expect(report({ fundingRate: -0.0006 })!.events).toEqual(["crowded-sellers"]);
  });

  test("never bridges a gap", () => {
    expect(report({ openInterest: contracts(100, 150, 23) })!.openInterestChangePercent).toBeNull();
    expect(report({ candles: candles(flat, MARKET_REPORT_CANDLES - 1) })).toBeNull();
    const hole = candles(flat, MARKET_REPORT_CANDLES + 1).filter((_, index) => index !== 300);
    expect(report({ candles: hole })).toBeNull();
  });
});
