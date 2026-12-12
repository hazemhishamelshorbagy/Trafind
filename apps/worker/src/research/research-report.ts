/**
 * What: `pnpm research:compare` prints every candidate's decision; `pnpm research:audit` checks
 * that every result still matches its committed rules and cached files, and Lina's journals and
 * ledgers their invariants.
 * Why: One view of all research, and a check a reviewer can run before trusting a result.
 */
import { auditResults, readDecisions } from "./research-records.js";
import { CACHE_ROOT, REPO_ROOT, RESULTS_ROOT } from "./paths.js";
import { auditLina } from "./lina-audit.js";

const value = (number: number | null, digits = 3) => (number === null ? "-" : number.toFixed(digits));

if (process.argv[2] === "audit") {
  const problems = [...auditResults(RESULTS_ROOT, CACHE_ROOT, REPO_ROOT), ...(await auditLina())];
  for (const problem of problems) console.log(`- ${problem}`);
  console.log(problems.length ? `${problems.length} problem(s)` : "Every result matches its lock, spec and files; Lina's journals keep their invariants.");
  process.exit(problems.length ? 1 : 0);
}
const rows = readDecisions(RESULTS_ROOT);
if (!rows.length) console.log("No study has run through the pipeline yet.");
for (const row of rows) {
  console.log(
    [row.study, row.period, row.family, row.kind, row.candidate, row.decision, `n=${row.sample}`,
      `net=${value(row.netDouble, 1)}`, `signal=${value(row.signalNetDouble, 1)}`, `dsr=${value(row.deflatedSharpe)}`,
      `holm=${value(row.holmP)}`, `noProfit=${value(row.noProfitShare)}`].join(" | "),
  );
}
