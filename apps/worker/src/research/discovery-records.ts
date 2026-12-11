/**
 * What: The office's copy of a discovery batch: the batch file joined with its lock, decision,
 * report or failure, as rows for research_batches and research_trials.
 * Why: Quinn's room may only state stored facts. This reads the committed files and changes
 * nothing; a lead is a trial whose only reason is that the batch was exploratory.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SaveResearchBatchInput } from "@trafind/database";
import type { CandidateDecision, CandidateEvidence } from "@trafind/trading-core";
import { batchStudyId, batchVerdicts, type StrategyBatch } from "./batch-files.js";

/** The reason every exploratory candidate that cleared all the rules is given. */
export const LEAD_REASON = "exploratory: a lead for a confirmatory study, not a confirmation";

const readJson = <T>(file: string): T | null => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : null);

export function batchRecord(batch: StrategyBatch, resultsRoot: string): SaveResearchBatchInput {
  const directory = join(resultsRoot, batchStudyId(batch));
  const decision = readJson<{ candidates: Record<string, CandidateDecision & { evidence: CandidateEvidence }> }>(join(directory, "decision-development.json"));
  const failure = readJson<{ error: string }>(join(directory, "failure-development.json"));
  const report = readJson<{ trials: number }>(join(directory, "report-development.json"));
  const lock = readJson<{ runs: { period: string; at: string }[] }>(join(directory, "lock.json"));
  const lastRun = lock?.runs.filter(({ period }) => period === "development").at(-1);
  const verdicts = batchVerdicts(batch, resultsRoot);
  return {
    id: batchStudyId(batch),
    origin: batch.origin,
    template: batch.generator.template,
    axes: batch.generator.axes,
    plannedOn: batch.plannedOn,
    market: batch.market,
    family: batch.family,
    idea: batch.idea,
    periodStart: batch.period.start,
    periodEnd: batch.period.end,
    runStatus: decision ? "FINISHED" : failure ? "FAILED" : "NOT_RUN",
    runAt: lastRun ? new Date(lastRun.at) : null,
    runError: decision ? null : (failure?.error ?? null),
    trialsCounted: decision ? (report?.trials ?? null) : null,
    refused: batch.refused,
    duplicates: batch.duplicates.length,
    trials: batch.hypotheses.map(({ id, label, spec, neighbours }) => {
      const found = decision?.candidates[id];
      const evidence = found?.evidence;
      return {
        id, label, spec: spec as never, neighbours,
        verdict: verdicts[id],
        reasons: found?.reasons ?? [],
        sample: evidence?.sample ?? null,
        netDouble: evidence?.netDouble ?? null,
        signalNetDouble: evidence?.signalNetDouble ?? null,
        deflatedSharpe: evidence?.deflatedSharpe ?? null,
        holmP: evidence?.holmP ?? null,
        noProfitShare: evidence?.noProfitShare ?? null,
      };
    }),
  };
}

/** Trials that cleared every rule of their exploratory batch: each needs a confirmatory study. */
export function isLead(trial: { verdict: string; reasons: string[] }): boolean {
  return trial.verdict === "UNCLEAR" && trial.reasons.length === 1 && trial.reasons[0] === LEAD_REASON;
}
