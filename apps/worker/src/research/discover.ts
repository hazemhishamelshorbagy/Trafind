/**
 * What: `pnpm discover plan <batch> <template> '<axes json>'` writes a new batch of generated
 * hypotheses; `pnpm discover list` shows every batch and what became of its hypotheses.
 * Why: Quinn's Strategy Discovery. Planning only writes the file: commit it (which registers
 * and counts the hypotheses), then run it like any study, `pnpm study d-<batch>`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STRATEGY_TEMPLATES } from "@trafind/trading-core";
import { batchStudyId, batchVerdicts, readBatches } from "./batch-files.js";
import { trialCount } from "./candidates.js";
import { planBatch } from "./discovery.js";
import { batchRecord, isLead } from "./discovery-records.js";
import { BATCHES_DIR, RESULTS_ROOT } from "./paths.js";

const [command, id, template, axes] = process.argv.slice(2);
try {
  if (command === "plan" && id && template && axes) {
    const batch = planBatch({
      id, template, axes: JSON.parse(axes) as Record<string, number[]>, market: "USD_M_FUTURES",
      plannedOn: new Date().toISOString().slice(0, 10), existing: readBatches(BATCHES_DIR),
    });
    mkdirSync(BATCHES_DIR, { recursive: true });
    writeFileSync(join(BATCHES_DIR, `${id}.json`), `${JSON.stringify(batch, null, 1)}\n`);
    console.log(`Batch ${id}: ${batch.hypotheses.length} hypotheses, ${batch.refused.length} refused, ${batch.duplicates.length} already registered.`);
    for (const { label, problems } of batch.refused) console.log(`  refused ${label}: ${problems.join("; ")}`);
    for (const { label, batch: earlier } of batch.duplicates) console.log(`  already in batch ${earlier}: ${label}`);
    console.log(`Trials counted after you commit it: ${trialCount() + batch.hypotheses.length}.`);
    console.log(`Next: commit apps/worker/src/research/batches/${id}.json, then pnpm study ${batchStudyId(batch)}.`);
  } else if (command === "list") {
    for (const batch of readBatches(BATCHES_DIR)) {
      const counts: Record<string, number> = {};
      for (const verdict of Object.values(batchVerdicts(batch, RESULTS_ROOT))) counts[verdict] = (counts[verdict] ?? 0) + 1;
      console.log(`${batchStudyId(batch)} ${batch.generator.template} (${batch.plannedOn}): ${Object.entries(counts).map(([verdict, count]) => `${count} ${verdict}`).join(", ")}`);
      for (const trial of batchRecord(batch, RESULTS_ROOT).trials.filter(isLead)) {
        console.log(`  lead ${trial.id} ${trial.label}: needs a confirmatory study on unseen data before any forward test`);
      }
    }
    console.log(`Trials counted: ${trialCount()}.`);
  } else {
    console.error("Usage: pnpm discover plan <batch> <template> '<axes json>' | pnpm discover list");
    console.error(`Templates: ${STRATEGY_TEMPLATES.map(({ name, parameters }) => `${name} (${parameters.join(", ")})`).join("; ")}`);
    process.exit(1);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
