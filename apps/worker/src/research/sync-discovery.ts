/**
 * What: `pnpm research:sync` copies every committed discovery batch, with its results, into
 * research_batches and research_trials for the office.
 * Why: Git holds the record; the table is a copy Quinn's room reads. Running it again updates
 * rows and never deletes one.
 */
import { prisma, saveResearchBatches } from "@trafind/database";
import { readBatches } from "./batch-files.js";
import { batchRecord } from "./discovery-records.js";
import { BATCHES_DIR, RESULTS_ROOT } from "./paths.js";

try {
  const records = readBatches(BATCHES_DIR).map((batch) => batchRecord(batch, RESULTS_ROOT));
  const trials = await saveResearchBatches(records);
  console.log(`Saved ${records.length} discovery batches with ${trials} trials.`);
} finally {
  await prisma.$disconnect();
}
