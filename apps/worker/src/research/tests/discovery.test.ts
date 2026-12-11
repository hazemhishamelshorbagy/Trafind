/**
 * What: Tests Quinn's Strategy Discovery: planning a batch from a grid, one id per idea,
 * duplicates across batches, the limits, registration and verdicts, and the study a batch becomes.
 * Why: Every generated hypothesis must be registered and counted before it runs, whatever
 * becomes of it, and never twice.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { canonicalSpec } from "@trafind/trading-core";
import { batchStudyId, batchVerdicts, hypothesisId, readBatches, type StrategyBatch } from "../batch-files.js";
import { batchCandidates, CANDIDATES, HAND_CANDIDATES, trialCount } from "../candidates.js";
import { batchSpec, batchStudy, MAX_BATCH, planBatch } from "../discovery.js";
import { DATA_LEDGER } from "../data-ledger.js";
import { batchRecord, isLead, LEAD_REASON } from "../discovery-records.js";
import { STUDIES } from "../studies/index.js";

const plan = (over: Partial<Parameters<typeof planBatch>[0]> = {}) =>
  planBatch({
    id: "b1", template: "ema-trend-4h", axes: { fast: [10, 20], slow: [40, 80], atrMultiple: [2] },
    market: "USD_M_FUTURES", plannedOn: "2026-12-11", existing: [], ...over,
  });

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "discovery-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("planBatch", () => {
  test("registers each grid point once, with an id taken from the idea itself", () => {
    const batch = plan();
    expect(batch.hypotheses).toHaveLength(4);
    for (const { id, spec } of batch.hypotheses) {
      expect(id).toBe(hypothesisId("USD_M_FUTURES", spec));
      expect(id).toMatch(/^g-[0-9a-f]{12}$/);
    }
    // The same idea written with its keys in another order has the same id.
    const [first] = batch.hypotheses;
    const reordered = JSON.parse(JSON.stringify({ stop: first.spec.stop, short: first.spec.short, long: first.spec.long, lookback: first.spec.lookback, decideEvery: first.spec.decideEvery, candles: first.spec.candles, version: 1 }));
    expect(canonicalSpec(reordered)).toBe(canonicalSpec(first.spec));
    expect(hypothesisId("USD_M_FUTURES", reordered)).toBe(first.id);
    expect(hypothesisId("SPOT", first.spec)).not.toBe(first.id);
    expect(plan()).toEqual(batch);
  });

  test("links neighbours by id and refuses a point without one", () => {
    const batch = plan();
    const ids = new Set(batch.hypotheses.map(({ id }) => id));
    for (const { id, neighbours } of batch.hypotheses) {
      expect(neighbours.length).toBeGreaterThan(0);
      expect(neighbours.every((one) => ids.has(one) && one !== id)).toBe(true);
    }
    expect(() => plan({ axes: { fast: [10], slow: [40], atrMultiple: [2] } })).toThrow("Without a neighbour");
  });

  test("never registers an idea twice, across batches", () => {
    const first = plan();
    const second = plan({ id: "b2", axes: { fast: [10, 20], slow: [40, 80, 120], atrMultiple: [2] }, existing: [first] });
    expect(second.duplicates.map(({ batch }) => batch)).toEqual(["b1", "b1", "b1", "b1"]);
    expect(second.hypotheses.map(({ label }) => label)).toEqual(["ema-trend-4h fast=10 slow=120 atrMultiple=2", "ema-trend-4h fast=20 slow=120 atrMultiple=2"]);
    expect(second.hypotheses.every(({ id }) => !first.hypotheses.some((one) => one.id === id))).toBe(true);
    expect(() => plan({ id: "b3", existing: [first] })).toThrow("registered already");
  });

  test("keeps refused points, and refuses Spot, unknown templates, big batches and reused ids", () => {
    const batch = plan({ template: "own-trend-weekly", axes: { days: [14, 21], stopPercent: [0.2, 0.95] } });
    expect(batch.hypotheses).toHaveLength(2);
    expect(batch.refused).toHaveLength(2);
    expect(batch.refused[0].problems.join()).toContain("stop.percent");
    expect(() => plan({ market: "SPOT" })).toThrow("Futures only");
    expect(() => plan({ template: "secret" })).toThrow('No strategy template "secret"');
    expect(() => plan({ id: "B 1" })).toThrow("batch id");
    expect(() => plan({ existing: [plan()] })).toThrow("exists already");
    const big = { fast: [5, 6, 7, 8, 9, 10, 11], slow: [40, 50, 60, 70, 80, 90, 100], atrMultiple: [2] };
    expect(() => plan({ axes: big })).toThrow(`at most ${MAX_BATCH}`);
  });
});

describe("registration", () => {
  const save = (batch: StrategyBatch) => {
    mkdirSync(join(root, "batches"), { recursive: true });
    writeFileSync(join(root, "batches", `${batch.id}.json`), JSON.stringify(batch));
  };

  test("a committed batch counts every hypothesis before it runs, and after it fails", () => {
    const batch = plan();
    save(batch);
    const results = join(root, "results");
    const counted = batchCandidates(join(root, "batches"), results);
    expect(counted.map(({ study, verdict }) => [study, verdict])).toEqual(batch.hypotheses.map(() => ["d-b1", "NOT_RUN"]));
    mkdirSync(join(results, "d-b1"), { recursive: true });
    writeFileSync(join(results, "d-b1", "failure-development.json"), JSON.stringify({ error: "x" }));
    expect(batchCandidates(join(root, "batches"), results).every(({ verdict }) => verdict === "FAILED")).toBe(true);
    const [a, b] = batch.hypotheses;
    writeFileSync(join(results, "d-b1", "decision-development.json"), JSON.stringify({ candidates: { [a.id]: { decision: "REJECT" }, [b.id]: { decision: "INCONCLUSIVE" } } }));
    const verdicts = batchVerdicts(batch, results);
    expect([verdicts[a.id], verdicts[b.id]]).toEqual(["REJECTED", "UNCLEAR"]);
  });

  test("a batch file must hold the batch it is named for", () => {
    mkdirSync(join(root, "batches"));
    writeFileSync(join(root, "batches", "b9.json"), JSON.stringify(plan()));
    expect(() => readBatches(join(root, "batches"))).toThrow("holds batch");
  });

  test("the repository's register, ledger and studies include every committed batch", () => {
    const committed = readBatches(join(process.cwd(), "apps/worker/src/research/batches"));
    const hypotheses = committed.flatMap(({ hypotheses: list }) => list);
    expect(CANDIDATES).toHaveLength(HAND_CANDIDATES.length + hypotheses.length);
    expect(trialCount()).toBe(57 + hypotheses.length);
    for (const batch of committed) {
      expect(DATA_LEDGER.some(({ study }) => study === batchStudyId(batch))).toBe(true);
      expect(STUDIES.some(({ spec }) => spec.id === batchStudyId(batch))).toBe(true);
    }
  });
});

test("a batch becomes an exploratory study of its hypotheses, each judged against its own neighbours", () => {
  const batch = plan();
  const spec = batchSpec(batch);
  expect(spec).toMatchObject({ id: "d-b1", kind: "EXPLORATORY", market: "USD_M_FUTURES", neighbours: [], candidates: batch.hypotheses.map(({ id }) => id) });
  const study = batchStudy(batch);
  expect(study.specFile).toBe("apps/worker/src/research/batches/b1.json");
  expect(Object.keys(study.strategies)).toEqual(spec.candidates);
  expect(study.neighboursOf!(batch.hypotheses[0].id)).toEqual(batch.hypotheses[0].neighbours);
  expect(study.strategies[batch.hypotheses[0].id]({} as never).name).toBe(batch.hypotheses[0].label);
});

describe("the office's copy", () => {
  test("joins a batch with its lock, decision and report, and marks leads", () => {
    const batch = plan();
    const results = join(root, "results");
    expect(batchRecord(batch, results)).toMatchObject({ id: "d-b1", runStatus: "NOT_RUN", runAt: null, trialsCounted: null });
    const [lead, rejected] = batch.hypotheses;
    const evidence = { sample: 400, netDouble: 120, signalNetDouble: 90, deflatedSharpe: 0.97, holmP: 0.01, noProfitShare: 0.02, neighbours: [5], withoutBestFive: 30, dataComplete: true };
    mkdirSync(join(results, "d-b1"), { recursive: true });
    writeFileSync(join(results, "d-b1", "lock.json"), JSON.stringify({ runs: [{ period: "development", at: "2026-12-12T10:00:00.000Z", commit: "abc" }] }));
    writeFileSync(join(results, "d-b1", "report-development.json"), JSON.stringify({ trials: 61 }));
    writeFileSync(join(results, "d-b1", "decision-development.json"), JSON.stringify({ candidates: {
      [lead.id]: { decision: "INCONCLUSIVE", reasons: [LEAD_REASON], evidence },
      [rejected.id]: { decision: "REJECT", reasons: ["net at double costs -3 not above 0"], evidence: { ...evidence, netDouble: -3 } },
    } }));
    const record = batchRecord(batch, results);
    expect(record).toMatchObject({ runStatus: "FINISHED", trialsCounted: 61, runAt: new Date("2026-12-12T10:00:00.000Z"), runError: null });
    expect(record.trials).toHaveLength(batch.hypotheses.length);
    const [first, second] = record.trials;
    expect(first).toMatchObject({ verdict: "UNCLEAR", netDouble: 120, deflatedSharpe: 0.97 });
    expect(isLead(first)).toBe(true);
    expect(second).toMatchObject({ verdict: "REJECTED", netDouble: -3 });
    expect(isLead(second)).toBe(false);
    expect(isLead({ verdict: "UNCLEAR", reasons: ["Holm p above 0.05"] })).toBe(false);
  });

  test("a failed run shows its error, its trials stay", () => {
    const batch = plan();
    const results = join(root, "results");
    mkdirSync(join(results, "d-b1"), { recursive: true });
    writeFileSync(join(results, "d-b1", "failure-development.json"), JSON.stringify({ error: "out of memory" }));
    const record = batchRecord(batch, results);
    expect(record).toMatchObject({ runStatus: "FAILED", runError: "out of memory" });
    expect(record.trials.every(({ verdict }) => verdict === "FAILED")).toBe(true);
  });
});
