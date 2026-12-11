/**
 * What: Tests the research framework's pure parts: spec validation, statistics, behaviour
 * events without lookahead, and the ACCEPT, REJECT or INCONCLUSIVE decision.
 * Why: Every study from 12 on is judged by these, so they must be right.
 */
import { describe, expect, test } from "vitest";
import type { Candle } from "../src/backtesting/backtest.types.js";
import { measureBehaviour, summarizeBehaviour, type Behaviour } from "../src/research/behaviour.js";
import { decideCandidate, type CandidateEvidence } from "../src/research/decision.js";
import { blockBootstrap, correlation, holmAdjust, summarizeSample } from "../src/research/statistics.js";
import { DEFAULT_PASS_RULES, monthsOf, validateStudySpec, type StudySpec } from "../src/research/study-spec.js";

const DAY = 86_400_000;
const spec = (over: Partial<StudySpec> = {}): StudySpec => ({
  id: "12",
  title: "Test",
  family: "MOMENTUM",
  kind: "CONFIRMATORY",
  hypothesis: "h",
  mechanism: "m",
  disproof: "d",
  parent: "M2",
  market: "USD_M_FUTURES",
  universe: "u",
  data: ["1d candles"],
  periods: { development: { start: "2027-01-01", end: "2027-07-01" } },
  candidates: ["A"],
  neighbours: ["A wider"],
  sampleMin: 10,
  rules: { ...DEFAULT_PASS_RULES },
  ...over,
});

const day = (index: number, open: number, close = open, high = Math.max(open, close), low = Math.min(open, close)): Candle => ({
  openTime: new Date(Date.UTC(2027, 0, 1) + index * DAY),
  closeTime: new Date(Date.UTC(2027, 0, 1) + (index + 1) * DAY - 1),
  open, high, low, close, volume: 1,
});

describe("study spec", () => {
  test("a complete spec has no problems", () => {
    expect(validateStudySpec(spec())).toEqual([]);
  });
  test("finds each kind of problem", () => {
    const problems = validateStudySpec(spec({
      id: "Bad Id",
      kind: "CONFIRMATORY",
      parent: undefined,
      periods: { development: { start: "2027-07-01", end: "2027-01-01" }, hidden: { start: "2026-01-01", end: "2026-02-01" } },
      candidates: ["A"],
      neighbours: ["A"],
      sampleMin: 0,
      rules: { ...DEFAULT_PASS_RULES, maxHolmP: 2 },
    }));
    expect(problems).toEqual(expect.arrayContaining([
      "id may hold only a-z, 0-9 and -",
      "development must end after it starts",
      "the hidden period must start after the development period ends",
      "candidate and neighbour names must be unique",
      "sampleMin must be a positive integer",
      "maxHolmP must be in (0, 1] or null",
      "a confirmatory study names the work it confirms (parent)",
    ]));
  });
  test("lists the months of a period", () => {
    expect(monthsOf({ start: "2026-11-15", end: "2027-02-01" })).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});

describe("statistics", () => {
  test("Holm's correction", () => {
    expect(holmAdjust([0.01, 0.04, 0.03, 0.005]).map((p) => +p.toFixed(6))).toEqual([0.03, 0.06, 0.06, 0.02]);
  });
  test("summary and t test", () => {
    const summary = summarizeSample([1, 2, 3, 4]);
    expect(summary).toMatchObject({ n: 4, mean: 2.5, positive: 1 });
    expect(summary.t).toBeCloseTo(2.5 / (Math.sqrt(5 / 3) / 2), 9);
    expect(summarizeSample([]).p).toBe(1);
  });
  test("block bootstrap is repeatable and bounded", () => {
    const up = Array.from({ length: 60 }, () => 0.01);
    expect(blockBootstrap(up).noProfitShare).toBe(0);
    expect(blockBootstrap(up.map((v) => -v)).noProfitShare).toBe(1);
    const mixed = Array.from({ length: 100 }, (_, i) => (i % 3 ? 0.01 : -0.015));
    expect(blockBootstrap(mixed)).toEqual(blockBootstrap(mixed));
    expect(correlation([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 12);
  });
});

describe("behaviour events", () => {
  const candles = [day(0, 100), day(1, 100, 110), day(2, 110, 120, 125, 105), day(3, 120, 118), day(4, 118, 130), day(5, 130), day(6, 130), day(7, 131)];

  test("the detector sees only candles up to its own, and events never overlap", () => {
    const seen: number[] = [];
    const rising: Behaviour = {
      name: "rise", lookback: 2, horizon: 2,
      detect: (history) => {
        expect(history).toHaveLength(2);
        seen.push(history[1].openTime.getTime());
        return history[1].close > history[0].close ? 1 : 0;
      },
    };
    const events = measureBehaviour(rising, [{ symbol: "X", candles, funding: [[candles[2].openTime.getTime(), 0.001], [candles[4].openTime.getTime(), 0.5]] }]);
    // Signal at day 1 (110 > 100): entry day 2 open 110, exit day 4 open 118; days 2-3 skipped.
    expect(events[0]).toMatchObject({ signalTime: candles[1].openTime.getTime(), side: 1, gross: 118 / 110 - 1, funding: 0.001 });
    expect(events[0].mae).toBeCloseTo(105 / 110 - 1, 12);
    expect(events[0].mfe).toBeCloseTo(125 / 110 - 1, 12);
    expect(seen).not.toContain(candles[2].openTime.getTime());
    expect(seen.every((time, index) => index === 0 || time > seen[index - 1])).toBe(true);
    expect(() => measureBehaviour({ ...rising, horizon: 0 }, [])).toThrow();
  });

  test("events of one day count once, and costs and the period apply", () => {
    const event = (symbol: string, dayIndex: number, gross: number) => ({
      symbol, signalTime: Date.UTC(2027, 0, 1) + dayIndex * DAY, entryTime: 0, exitTime: 0, side: 1 as const, gross, funding: 0.001, mae: -0.01, mfe: 0.02,
    });
    const report = summarizeBehaviour(
      [event("X", 0, 0.02), event("Y", 0, 0.04), event("X", 3, -0.01), event("X", 400, 1)],
      { normal: 0.002, double: 0.004 },
      { start: "2027-01-01", end: "2027-07-01" },
    );
    expect(report).toMatchObject({ events: 3, days: 2 });
    expect(report.gross.mean).toBeCloseTo((0.03 - 0.01) / 2, 12);
    expect(report.netDouble.mean).toBeCloseTo((0.03 - 0.01) / 2 - 0.005, 12);
    expect(report.dailyNetDouble).toHaveLength(2);
    expect(report.bySymbol.Y).toBeCloseTo(0.04, 12);
  });
});

describe("decision", () => {
  const evidence = (over: Partial<CandidateEvidence> = {}): CandidateEvidence => ({
    sample: 50, netDouble: 100, signalNetDouble: 80, deflatedSharpe: 0.97, holmP: 0.01, noProfitShare: 0.05,
    neighbours: [30], withoutBestFive: 10, dataComplete: true, ...over,
  });
  test("accepts a confirmatory candidate that passes every rule", () => {
    expect(decideCandidate(spec(), evidence())).toEqual({ decision: "ACCEPT", reasons: [] });
  });
  test("rejects a loss at double costs", () => {
    expect(decideCandidate(spec(), evidence({ netDouble: -1 })).decision).toBe("REJECT");
  });
  test("is inconclusive on a small sample, missing data, a failed rule, or exploratory work", () => {
    expect(decideCandidate(spec(), evidence({ sample: 3 })).decision).toBe("INCONCLUSIVE");
    expect(decideCandidate(spec(), evidence({ dataComplete: false })).decision).toBe("INCONCLUSIVE");
    expect(decideCandidate(spec(), evidence({ signalNetDouble: -5 })).reasons).toEqual(["signal-only run not profitable at double costs"]);
    expect(decideCandidate(spec(), evidence({ deflatedSharpe: null })).reasons).toEqual(["deflated Sharpe below 0.95: not measured"]);
    expect(decideCandidate(spec(), evidence({ neighbours: [-1] })).decision).toBe("INCONCLUSIVE");
    expect(decideCandidate(spec({ kind: "EXPLORATORY" }), evidence()).decision).toBe("INCONCLUSIVE");
  });
});
