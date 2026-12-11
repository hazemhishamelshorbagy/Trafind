/**
 * What: Every study that runs through the shared pipeline (`pnpm study <id>`).
 * Why: One list the study, compare and audit commands read. A study is added here in its rules
 * commit, with its spec, its candidates in candidates.ts and its data in data-ledger.ts, before
 * it is run (docs/research-framework.md). Studies 1 to 11 predate the pipeline and keep their
 * own scripts. Each committed discovery batch (research/batches) is a study too, "d-<batch>".
 */
import type { StudyDefinition } from "../../backtesting/study-runner.js";
import { readBatches } from "../batch-files.js";
import { batchStudy } from "../discovery.js";
import { BATCHES_DIR } from "../paths.js";
import { STUDY_12 } from "./study-12.js";

export const STUDIES: readonly StudyDefinition[] = [STUDY_12 as StudyDefinition, ...readBatches(BATCHES_DIR).map(batchStudy)];

export function findStudy(id: string, studies: readonly StudyDefinition[] = STUDIES): StudyDefinition {
  const study = studies.find(({ spec }) => spec.id === id);
  if (!study) {
    throw new Error(`No study "${id}" in research/studies/index.ts. Known: ${studies.map(({ spec }) => spec.id).join(", ") || "none"}`);
  }
  return study;
}
