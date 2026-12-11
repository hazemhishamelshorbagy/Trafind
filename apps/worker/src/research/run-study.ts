/**
 * What: `pnpm study <id> [--hidden]` runs a registered study's development period, or its
 * hidden period once, and prints the decision of each candidate.
 * Why: The one entry point of the research pipeline; it refuses uncommitted or changed rules.
 */
import { runStudy } from "../backtesting/study-runner.js";
import { realGit } from "../backtesting/study-lock.js";
import { CACHE_ROOT, REGISTER_FILE, REPO_ROOT, RESULTS_ROOT } from "./paths.js";
import { findStudy } from "./studies/index.js";

const [id, flag] = process.argv.slice(2);
if (!id) {
  console.error("Usage: pnpm study <id> [--hidden]");
  process.exit(1);
}
try {
  const outcome = await runStudy(findStudy(id), {
    period: flag === "--hidden" ? "hidden" : "development",
    git: realGit(REPO_ROOT),
    resultsRoot: RESULTS_ROOT,
    cacheRoot: CACHE_ROOT,
    registerFile: REGISTER_FILE,
    repoRoot: REPO_ROOT,
  });
  console.log(`Study ${outcome.study}, ${outcome.period}: ${outcome.decision}`);
  for (const issue of outcome.dataIssues) console.log(`  data: ${issue}`);
  for (const [name, { decision, reasons, evidence }] of Object.entries(outcome.candidates)) {
    console.log(`  ${name}: ${decision} (sample ${evidence.sample}, net double ${evidence.netDouble.toFixed(2)})`);
    for (const reason of reasons) console.log(`    - ${reason}`);
  }
  console.log("Commit apps/worker/research-results with the result section in docs/strategy-research.md.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
