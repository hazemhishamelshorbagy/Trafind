/**
 * What: Tests that study results are saved with the standard metrics and only for
 * registered candidates.
 * Why: From study 12 every study reports through saveStudyResults.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { batchCandidates, CANDIDATES, HAND_CANDIDATES, isRegistered, trialCount } from "../../research/candidates.js";
import { reportRun, saveStudyResults, sharpeSpread, type StudyRun } from "../study-results.js";

const run = (candidate: string, dailyReturns: number[], runKind: StudyRun["run"] = "account"): StudyRun => ({
  candidate,
  period: "long term",
  costs: "double",
  run: runKind,
  trades: [
    { pnl: 20, side: "LONG", symbol: "BTCUSDT", entryTime: "2026-01-01", exitTime: "2026-01-02" },
    { pnl: -10, side: "SHORT", symbol: "ETHUSDT", entryTime: "2026-01-03", exitTime: "2026-01-04" },
  ],
  dailyReturns,
});

test("the register holds every candidate of studies 1 to 11 and forward test 1", () => {
  const byStudy = (study: string) => CANDIDATES.filter((candidate) => candidate.study === study).length;
  expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((study) => byStudy(String(study)))).toEqual([6, 6, 1, 1, 2, 29, 2, 2, 1, 2, 2]);
  expect(byStudy("FT1")).toBe(2);
  // 57 hand-written candidates, then every hypothesis of a committed discovery batch.
  expect(HAND_CANDIDATES).toHaveLength(57);
  expect(trialCount()).toBe(57 + batchCandidates().length);
  expect(new Set(CANDIDATES.map(({ study, name }) => `${study}/${name}`)).size).toBe(CANDIDATES.length);
  expect(CANDIDATES.filter(({ verdict }) => verdict === "PASSED")).toHaveLength(1);
});

test("a report carries the metrics, both sides, and a deflated Sharpe ratio", () => {
  const report = reportRun(run("x", [0.01, -0.005, 0.002, 0.004]), 56, 0.05);
  expect(report.metrics.all).toMatchObject({ trades: 2, netProfit: 10, profitFactor: 2, expectancy: 5 });
  expect(report.metrics.long.netProfit).toBe(20);
  expect(report.metrics.short.netProfit).toBe(-10);
  expect(report.daily?.observations).toBe(4);
  expect(report.deflatedSharpe).toBeGreaterThan(0);
  expect(report.deflatedSharpe).toBeLessThan(1);
  expect(reportRun(run("x", [0, 0, 0]), 56, 0.05)).toMatchObject({ daily: null, deflatedSharpe: null });
});

test("the spread of Sharpe ratios is never below luck's", () => {
  expect(sharpeSpread([run("a", [0, 0, 0, 0])])).toBe(0.5);
  expect(sharpeSpread([run("a", [0.01, -0.01, 0.02]), run("b", [0.02, -0.01, 0.0])])).toBeGreaterThanOrEqual(1 / Math.sqrt(3));
  expect(sharpeSpread([run("a", [0.01, -0.01, 0.02], "signal")])).toBe(0);
});

test("saves report and trades, and refuses unregistered candidates", () => {
  const directory = mkdtempSync(join(tmpdir(), "study-results-"));
  try {
    const name = "Reversal daily";
    expect(isRegistered("10", name)).toBe(true);
    const reports = saveStudyResults(directory, "10", [run(name, [0.01, -0.01, 0.02]), run(name, [0.01, 0.0, 0.02], "signal")]);
    expect(reports.map(({ run: kind }) => kind)).toEqual(["account", "signal"]);
    const saved = JSON.parse(readFileSync(join(directory, "report.json"), "utf8"));
    expect(saved).toMatchObject({ study: "10", trials: trialCount() });
    expect(JSON.parse(readFileSync(join(directory, "trades.json"), "utf8"))[0].trades).toHaveLength(2);
    expect(() => saveStudyResults(directory, "12", [run("New idea", [0.01, 0, 0.02])])).toThrow("Register these candidates");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
