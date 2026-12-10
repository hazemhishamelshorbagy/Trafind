import { describe, expect, test } from "vitest";
import {
  calculateCarry,
  chooseByRecentFunding,
  chooseWithHindsight,
  type CarryConfig,
  type FundingEvent,
} from "../funding-carry.js";

const EIGHT_HOURS = 8 * 3_600_000;
const config: CarryConfig = { costPerChange: 0.0025, capital: 2, cashRate: 0.04 };
const toEvents = (rates: number[]): FundingEvent[] => rates.map((rate, index) => [index * EIGHT_HOURS, rate]);

describe("calculateCarry", () => {
  const events = toEvents(new Array<number>(1095).fill(0.0001));
  const end = 1095 * EIGHT_HOURS;

  test("a position held all year gets every later event, and pays to open and close", () => {
    const result = calculateCarry(events, events.map(() => true), end, config);
    expect(result.yearly).toBeCloseTo((1094 * 0.0001 - 0.005) / 2, 12);
    expect(result).toMatchObject({ openShare: 1, changes: 2 });
  });

  test("cash earns interest", () => {
    expect(calculateCarry(events, events.map(() => false), end, config).yearly).toBeCloseTo(0.04, 12);
  });
});

describe("chooseByRecentFunding", () => {
  test("opens after a week of high funding, closes after low funding, and never looks ahead", () => {
    // 0.0002 every 8 hours is 21.9% a year, and 0 is below 5%.
    const events = toEvents([...new Array<number>(30).fill(0.0002), ...new Array<number>(30).fill(0)]);
    const choices = chooseByRecentFunding(events, 0);
    // 15% a year needs 15 of the 21 events in a week; 5% needs 5.
    expect(choices.indexOf(true)).toBe(14);
    expect(choices.lastIndexOf(true)).toBe(30 + 15);
    expect(chooseByRecentFunding(events.slice(0, 40), 0)).toEqual(choices.slice(0, 40));
  });
});

test("hindsight finds the best of all possible choices", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const events = toEvents(Array.from({ length: 10 }, (_, index) => Math.sin(seed * 78.233 + index * index) * 0.006));
    const end = 10 * EIGHT_HOURS;
    const all = Array.from({ length: 1024 }, (_, bits) =>
      calculateCarry(events, events.map((_event, index) => Boolean(bits & (1 << index))), end, config).yearly);
    const best = calculateCarry(events, chooseWithHindsight(events, end, config), end, config).yearly;
    expect(best).toBeCloseTo(Math.max(...all), 9);
  }
});
