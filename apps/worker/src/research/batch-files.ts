/**
 * What: Batches of generated strategy hypotheses, as committed JSON files in
 * apps/worker/src/research/batches, and the verdict of each hypothesis read from its results.
 * Why: Discovery engine stage B. A batch file is the pre-registration of every hypothesis in it:
 * committing it registers and counts them all (candidates.ts) before any of them runs, and the
 * study lock refuses a batch changed after its first run. Kept free of heavy imports, because
 * the candidate register reads it.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalSpec, type GridValues, type ResearchMarket, type StrategyFamily, type StrategySpec, type StudyPeriod } from "@trafind/trading-core";

export interface BatchHypothesis {
  /** "g-" and 12 hex digits of the hash of the market and the canonical spec: one id per idea. */
  id: string;
  label: string;
  values: GridValues;
  spec: StrategySpec;
  /** Ids of hypotheses in the same batch one grid step away. */
  neighbours: string[];
}

export interface StrategyBatch {
  /** Lower-case letters, digits and dashes; the study id is "d-<id>". */
  id: string;
  /** How the hypotheses were made: only "grid" so far. */
  origin: "grid";
  generator: { template: string; axes: Record<string, number[]> };
  /** The day the batch was planned, UTC. */
  plannedOn: string;
  market: ResearchMarket;
  family: StrategyFamily;
  idea: string;
  universe: string;
  period: StudyPeriod;
  /** Days of history before each block the features may use. */
  warmupDays: number;
  sampleMin: number;
  hypotheses: BatchHypothesis[];
  /** Grid points that failed validation: never run, never counted. */
  refused: { label: string; problems: string[] }[];
  /** Grid points already registered by an earlier batch: not registered again. */
  duplicates: { label: string; id: string; batch: string }[];
}

export type HypothesisVerdict = "REJECTED" | "UNCLEAR" | "PASSED" | "FAILED" | "NOT_RUN";

export const batchStudyId = (batch: Pick<StrategyBatch, "id">) => `d-${batch.id}`;

export function hypothesisId(market: ResearchMarket, spec: StrategySpec): string {
  return `g-${createHash("sha256").update(`${market}\n${canonicalSpec(spec)}`).digest("hex").slice(0, 12)}`;
}

/** Every batch file in `directory`, in id order. */
export function readBatches(directory: string): StrategyBatch[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const batch = JSON.parse(readFileSync(join(directory, name), "utf8")) as StrategyBatch;
      if (`${batch.id}.json` !== name) throw new Error(`Batch file ${name} holds batch "${batch.id}"`);
      return batch;
    });
}

/** What the development run decided for each hypothesis of a batch; FAILED when the run failed. */
export function batchVerdicts(batch: StrategyBatch, resultsRoot: string): Record<string, HypothesisVerdict> {
  const directory = join(resultsRoot, batchStudyId(batch));
  const decisionFile = join(directory, "decision-development.json");
  const decided = existsSync(decisionFile)
    ? (JSON.parse(readFileSync(decisionFile, "utf8")) as { candidates: Record<string, { decision: string }> }).candidates
    : {};
  const failed = !existsSync(decisionFile) && existsSync(join(directory, "failure-development.json"));
  const verdicts: Record<string, HypothesisVerdict> = {};
  for (const { id } of batch.hypotheses) {
    const decision = decided[id]?.decision;
    verdicts[id] = decision === "REJECT" ? "REJECTED" : decision === "INCONCLUSIVE" ? "UNCLEAR" : decision === "ACCEPT" ? "PASSED" : failed ? "FAILED" : "NOT_RUN";
  }
  return verdicts;
}
