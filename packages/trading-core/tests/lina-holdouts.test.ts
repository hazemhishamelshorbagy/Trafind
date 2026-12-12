/**
 * What: Tests Lina's holdouts: slices, the evidence file and its approval, the unit registry,
 * round timing and the event-days a member may be confirmed on (phase C3b).
 * Why: Revision 5 lists what C3b must prove: planted exposures marked; UNLOGGED flags; a round
 * using days before its commit plus the embargo refused (a round may begin inside a started
 * slice, decided 2026-12-12); days inside the embargo refused; a fully
 * exposed holdout reported invalid.
 */
import { describe, expect, test } from "vitest";
import {
  addDays,
  buildEvidence,
  consumeSlice,
  eligibleEventDays,
  EXPOSURE_SOURCES,
  findHoldout,
  HoldoutRegistry,
  holdoutSlice,
  roundWindow,
  validateApproval,
  validateRoundTiming,
  type EvidenceApproval,
  type ExposureRecord,
  type HoldoutEvidence,
} from "../src/index.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const sources = EXPOSURE_SOURCES.map((source) => ({ source, query: `query ${source}`, rows: 1 }));

function evidence(holdout: "H1" | "H2" | "H3", records: ExposureRecord[], through = "2027-12-31", unloggedBefore = "2026-12-13"): HoldoutEvidence {
  return buildEvidence({ holdout: findHoldout(holdout), generatedAt: "2026-12-12T10:00:00.000Z", through, sources, records, unloggedBefore, limits: ["only stored records"] });
}

const approve = (e: HoldoutEvidence): EvidenceApproval => ({ holdout: e.holdout, evidenceHash: e.hash, by: "USER", commit: COMMIT, approvedOn: "2026-12-12" });
const record = (change: Partial<ExposureRecord>): ExposureRecord => ({
  source: "api_read_log", market: "SPOT", symbol: "BTCUSDT", start: "2027-08-01", end: "2027-08-03", reason: "the office read /candles", ref: "api_read_log/1", ...change,
});

describe("slices", () => {
  test("are 6 months from the holdout's start, cut at its end", () => {
    expect(holdoutSlice(findHoldout("H2"), 0)).toMatchObject({ start: "2026-12-11", end: "2027-06-10" });
    expect(holdoutSlice(findHoldout("H2"), 1)).toMatchObject({ start: "2027-06-11", end: "2027-12-10" });
    expect(holdoutSlice(findHoldout("H1"), 0)).toMatchObject({ start: "2018-01-01", end: "2018-06-30" });
    expect(holdoutSlice(findHoldout("H1"), 5)).toMatchObject({ start: "2020-07-01", end: "2020-09-14" });
    expect(() => holdoutSlice(findHoldout("H1"), 6)).toThrow("no slice");
    expect(holdoutSlice(findHoldout("H3"), 0)).toMatchObject({ start: "2027-06-15", end: "2027-12-14" });
  });
});

describe("evidence and approval", () => {
  test("queries every source, keeps only the holdout's market and days, and is hashed", () => {
    const e = evidence("H2", [
      record({}),
      record({ market: "FUTURES", ref: "api_read_log/2" }),
      record({ start: "2026-11-01", end: "2026-12-12", ref: "api_read_log/3" }),
      record({ start: "2025-01-01", end: "2025-02-01", ref: "api_read_log/4" }),
    ]);
    expect(e.exposures.map(({ ref }) => ref)).toEqual(["api_read_log/3", "api_read_log/1"]);
    expect(e.exposures[0]).toMatchObject({ start: "2026-12-11", end: "2026-12-12" });
    expect(() => buildEvidence({ ...{ holdout: findHoldout("H2"), generatedAt: "x", through: "2027-01-01", records: [], unloggedBefore: "2027-01-01", limits: [] }, sources: sources.slice(1) })).toThrow("every source");
  });

  test("only the user's approval of this exact evidence counts", () => {
    const e = evidence("H2", [record({})]);
    expect(validateApproval(approve(e), e)).toEqual([]);
    expect(validateApproval(undefined, e)[0]).toContain("no approval");
    expect(validateApproval({ ...approve(e), by: "LINA" }, e).join()).toContain("only the user");
    expect(validateApproval({ ...approve(e), evidenceHash: "0".repeat(64) }, e).join()).toContain("other evidence");
    expect(validateApproval({ ...approve(e), commit: "abc" }, e).join()).toContain("full git hash");
    const tampered = { ...e, exposures: [] };
    expect(validateApproval(approve(e), tampered).join()).toContain("changed after it was written");
    expect(() => new HoldoutRegistry(e, undefined)).toThrow("approved evidence");
  });
});

describe("registry", () => {
  test("marks planted exposures, every-symbol records, reserved and consumed units", () => {
    const e = evidence("H2", [
      record({}),
      record({ symbol: "*", source: "research", start: "2027-09-10", end: "2027-09-10", reason: "study 13", ref: "data-ledger" }),
    ]);
    const consumed = [{ roundId: "r-1", holdout: "H2" as const, index: 2, market: "SPOT" as const, start: "2027-12-11", end: "2028-06-10" }];
    const reserved = [{ market: "SPOT" as const, symbol: "SOLUSDT", start: "2027-10-01", end: "2027-10-31", reason: "forward test 2" }];
    const registry = new HoldoutRegistry(e, approve(e), consumed, reserved);
    expect(registry.status("BTCUSDT", "2027-08-02")).toMatchObject({ state: "EXPOSED" });
    expect(registry.status("BTCUSDT", "2027-08-02").reasons[0]).toContain("api_read_log/1");
    expect(registry.status("ETHUSDT", "2027-08-02").state).toBe("ELIGIBLE");
    expect(registry.status("ETHUSDT", "2027-09-10").state).toBe("EXPOSED");
    expect(registry.status("SOLUSDT", "2027-10-05")).toMatchObject({ state: "RESERVED", reasons: ["forward test 2"] });
    expect(registry.status("ETHUSDT", "2028-01-01")).toMatchObject({ state: "CONSUMED", reasons: ["round r-1"] });
    expect(() => registry.status("ETHUSDT", "2026-12-01")).toThrow("outside H2");
  });

  test("flags UNLOGGED days, which stay ELIGIBLE", () => {
    const e = evidence("H2", [], "2027-12-31", "2026-12-20");
    const registry = new HoldoutRegistry(e, approve(e));
    expect(registry.status("BTCUSDT", "2026-12-15")).toEqual({ state: "ELIGIBLE", reasons: [], unlogged: true });
    expect(registry.status("BTCUSDT", "2026-12-20").unlogged).toBe(false);
  });

  test("reports a fully exposed holdout invalid, and no round may use it", () => {
    const e = evidence("H1", [record({ symbol: "*", source: "research", start: "2018-01-01", end: "2020-09-14", reason: "study X", ref: "ledger" })], "2026-12-11", "2026-12-13");
    const registry = new HoldoutRegistry(e, approve(e));
    expect(registry.validity(["BTCUSDT", "ETHUSDT"])).toMatchObject({ valid: false });
    expect(validateRoundTiming({ id: "r-1", holdout: "H1", slice: 0, commitDate: "2027-01-05" }, registry, ["BTCUSDT"]).join()).toContain("invalid");
    const partly = evidence("H1", [record({ symbol: "BTCUSDT", source: "research", start: "2018-01-01", end: "2020-09-14", reason: "x", ref: "y" })], "2026-12-11");
    expect(new HoldoutRegistry(partly, approve(partly)).validity(["BTCUSDT", "ETHUSDT"]).valid).toBe(true);
  });

  test("a prospective holdout is never invalid: the office exposes every day after the commit", () => {
    const e = evidence("H2", [record({ symbol: "*", start: "2026-12-11", end: "2027-12-31" })]);
    const registry = new HoldoutRegistry(e, approve(e));
    expect(registry.validity(["BTCUSDT"])).toMatchObject({ valid: true });
    expect(registry.validity(["BTCUSDT"]).exposed).toBe(registry.validity(["BTCUSDT"]).units);
    expect(validateRoundTiming({ id: "r-1", holdout: "H2", slice: 0, commitDate: "2026-12-20" }, registry, ["BTCUSDT"])).toEqual([]);
  });
});

describe("round timing", () => {
  const e = evidence("H2", [record({})]);
  const registry = new HoldoutRegistry(e, approve(e));

  test("a prospective round may begin inside a started slice, using only days from commit + embargo", () => {
    expect(validateRoundTiming({ id: "r-1", holdout: "H2", slice: 0, commitDate: "2026-12-20" })).toEqual([]);
    expect(roundWindow({ id: "r-1", holdout: "H2", slice: 0, commitDate: "2026-12-20" })).toMatchObject({ firstDay: "2027-01-09", lastDay: "2027-06-10", label: "PROSPECTIVE" });
    expect(validateRoundTiming({ id: "r-1", holdout: "H2", slice: 0, commitDate: "2027-05-21" })).toEqual([]);
    expect(validateRoundTiming({ id: "r-1", holdout: "H2", slice: 0, commitDate: "2027-05-22" }).join()).toContain("past its slice's end");
    expect(validateRoundTiming({ id: "r-1", holdout: "H2", slice: 1, commitDate: "2027-06-10" })).toEqual([]);
    expect(roundWindow({ id: "r-1", holdout: "H2", slice: 1, commitDate: "2027-01-05" })).toMatchObject({ firstDay: "2027-07-01", lastDay: "2027-12-10", label: "PROSPECTIVE" });
  });

  test("H1 is retrospective: the round comes after its days, and is labelled so", () => {
    expect(validateRoundTiming({ id: "r-h1", holdout: "H1", slice: 0, commitDate: "2027-01-05" })).toEqual([]);
    expect(roundWindow({ id: "r-h1", holdout: "H1", slice: 0, commitDate: "2027-01-05" })).toMatchObject({ firstDay: "2018-01-21", label: "RETROSPECTIVE" });
  });

  test("a consumed slice is never used again", () => {
    const round = { id: "r-1", holdout: "H2" as const, slice: 1, commitDate: "2027-01-05" };
    const used = new HoldoutRegistry(e, approve(e), [consumeSlice(round)]);
    expect(consumeSlice(round)).toMatchObject({ start: "2027-06-11", end: "2027-12-10", market: "SPOT" });
    expect(validateRoundTiming({ ...round, id: "r-2" }, used).join()).toContain("consumed");
  });

  test("event-days: embargo, commit plus embargo, slice end, information date, outcome window, exposure", () => {
    const round = { id: "r-1", holdout: "H2" as const, slice: 1, commitDate: "2027-06-01" };
    const result = eligibleEventDays({
      registry,
      round,
      symbol: "BTCUSDT",
      informationDate: "2027-07-05",
      horizonDays: 1,
      eventDays: ["2027-06-15", "2027-07-03", "2027-07-10", "2027-07-31", "2027-08-02", "2027-12-09", "2027-12-10"],
    });
    // Exposure of 2027-08-01..03 was recorded after the round's commit: allowed and reported.
    expect(result.days).toEqual(["2027-07-10", "2027-07-31", "2027-08-02", "2027-12-09"]);
    expect(result.exposedAfterCommitShare).toBe(0.5);
    const reason = (day: string) => result.refused.find((r) => r.day === day)!.reason;
    expect(reason("2027-06-15")).toContain("inside the embargo");
    expect(reason("2027-07-03")).toContain("information date");
    expect(reason("2027-12-10")).toContain("past the slice");
    expect(result.label).toBe("PROSPECTIVE");
  });

  test("a retrospective round (H1) refuses recorded exposure", () => {
    const h1 = evidence("H1", [record({ start: "2018-03-01", end: "2018-03-02" })], "2026-12-11", "2026-12-13");
    const reg = new HoldoutRegistry(h1, approve(h1));
    const result = eligibleEventDays({ registry: reg, round: { id: "r", holdout: "H1", slice: 0, commitDate: "2027-01-05" }, symbol: "BTCUSDT", informationDate: "2017-12-31", horizonDays: 1, eventDays: ["2018-02-28", "2018-03-05"] });
    expect(result.days).toEqual(["2018-03-05"]);
    expect(result.refused[0]!.reason).toContain("EXPOSED");
    expect(result.exposedAfterCommitShare).toBe(0);
  });

  test("days the evidence does not cover are UNAUDITED and refused", () => {
    const early = evidence("H2", [], "2027-03-31", "2026-12-13");
    const reg = new HoldoutRegistry(early, approve(early));
    expect(reg.status("BTCUSDT", "2027-04-01")).toMatchObject({ state: "UNAUDITED" });
    const result = eligibleEventDays({ registry: reg, round: { id: "r", holdout: "H2", slice: 0, commitDate: "2026-12-20" }, symbol: "BTCUSDT", informationDate: "2026-12-01", horizonDays: 1, eventDays: ["2027-03-30", "2027-03-31"] });
    expect(result.days).toEqual(["2027-03-30"]);
    expect(result.refused[0]!.reason).toContain("UNAUDITED");
  });

  test("a later commit moves the first day: days before commit plus embargo are refused", () => {
    const h1 = evidence("H1", [], "2026-12-11", "2026-12-13");
    const reg = new HoldoutRegistry(h1, approve(h1));
    const late = eligibleEventDays({ registry: reg, round: { id: "r", holdout: "H1", slice: 0, commitDate: "2027-01-05" }, symbol: "BTCUSDT", informationDate: "2017-12-31", horizonDays: 0, eventDays: ["2018-01-10", "2018-01-21"] });
    expect(late.days).toEqual(["2018-01-21"]);
    expect(late.label).toBe("RETROSPECTIVE");
    const prospectiveEarly = roundWindow({ id: "r", holdout: "H3", slice: 0, commitDate: "2027-06-14" });
    expect(prospectiveEarly.firstDay).toBe(addDays("2027-06-15", 20));
  });

  test("in a started slice, days before commit + embargo are refused even when outside the embargo", () => {
    const result = eligibleEventDays({ registry, round: { id: "r", holdout: "H2", slice: 0, commitDate: "2027-01-10" }, symbol: "ETHUSDT", informationDate: "2026-12-01", horizonDays: 0, eventDays: ["2027-01-05", "2027-01-29", "2027-01-30"] });
    expect(result.days).toEqual(["2027-01-30"]);
    expect(result.refused.map((r) => r.reason)).toEqual(["2027-01-05 is before the round's commit plus the embargo", "2027-01-29 is before the round's commit plus the embargo"]);
    expect(result.label).toBe("PROSPECTIVE");
  });

  test("the share of UNLOGGED event-days is reported", () => {
    const h1 = evidence("H1", [], "2026-12-11", "2026-12-13");
    const reg = new HoldoutRegistry(h1, approve(h1));
    const result = eligibleEventDays({ registry: reg, round: { id: "r", holdout: "H1", slice: 0, commitDate: "2027-01-05" }, symbol: "BTCUSDT", informationDate: "2017-12-31", horizonDays: 1, eventDays: ["2018-02-01", "2018-03-01"] });
    expect(result.unloggedShare).toBe(1);
  });

  test("a round that may not run cannot list event-days", () => {
    expect(() => eligibleEventDays({ registry, round: { id: "r", holdout: "H2", slice: 0, commitDate: "2027-06-01" }, symbol: "BTCUSDT", informationDate: "2026-01-01", horizonDays: 1, eventDays: [] })).toThrow("may not run");
  });
});
