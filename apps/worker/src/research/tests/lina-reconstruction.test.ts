/**
 * What: Tests the historical trial count and the H1 check.
 * Why: Lina's N and holdout must come out the same on every run, and be counted conservatively.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { buildLinaC0Report } from "../lina-c0-report.js";
import { holdoutOverlaps, reconstructTrials } from "../lina-reconstruction.js";
import { RESULTS_ROOT } from "../paths.js";

describe("reconstructTrials", () => {
  const candidates = [
    { study: "1", name: "a", verdict: "REJECTED" as const },
    { study: "1", name: "b", verdict: "REJECTED" as const },
    { study: "2", name: "c", verdict: "REJECTED" as const },
  ];

  test("counts an INCOMPLETE study four times, and adds unregistered trials", () => {
    const result = reconstructTrials(
      candidates,
      [
        { study: "1", state: "INCOMPLETE", reason: "" },
        { study: "2", state: "COMPLETE", reason: "" },
      ],
      [{ source: "office", trials: 3, note: "" }],
    );
    expect(result.listed).toBe(6);
    expect(result.counted).toBe(2 * 4 + 1 + 3);
    expect(result.sensitivity).toEqual([12, 24, 120]);
  });

  test("refuses a study without a record state", () => {
    expect(() => reconstructTrials(candidates, [], [])).toThrow("Study 1 has no record state");
  });
});

describe("holdoutOverlaps", () => {
  const read = (start: string, end: string, market: "SPOT" | "USD_M_FUTURES" = "SPOT") => ({
    study: "x", market, start, end, use: "DEVELOPMENT", source: "",
  });

  test("finds reads that touch the holdout, clipped to it", () => {
    expect(holdoutOverlaps([read("2020-11-01", "2021-03-01")], "SPOT", "2018-01-01", "2020-12-31")).toEqual([
      { study: "x", use: "DEVELOPMENT", start: "2020-11-01", end: "2021-01-01", source: "" },
    ]);
  });

  test("ignores other markets and reads that start the day after the holdout", () => {
    expect(
      holdoutOverlaps([read("2019-01-01", "2020-01-01", "USD_M_FUTURES"), read("2021-01-01", "2022-01-01")], "SPOT", "2018-01-01", "2020-12-31"),
    ).toEqual([]);
  });
});

describe("the committed C0 report", () => {
  test("matches the committed file; run pnpm research:lina-c0 after changing its sources", () => {
    const committed = JSON.parse(readFileSync(join(RESULTS_ROOT, "lina-c0", "reconstruction.json"), "utf8"));
    expect(JSON.parse(JSON.stringify(buildLinaC0Report()))).toEqual(committed);
  });

  test("covers every registered study", () => {
    const studies = buildLinaC0Report().trials.rows.map((row) => row.study);
    expect(studies).toEqual(expect.arrayContaining(["1", "6", "11", "12", "FT1", "d-b1"]));
  });
});
