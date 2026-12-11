/**
 * What: Reads the committed study results and checks them: a table of every candidate's
 * decision, and an audit that locks, spec hashes and cached files still agree.
 * Why: Results are trusted only when the rules were committed before the run and nothing
 * was changed after; `pnpm research:compare` and `pnpm research:audit` use this.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256, type StudyLock } from "../backtesting/study-lock.js";
import type { StudyOutcome } from "../backtesting/study-runner.js";

export interface DecisionRow {
  study: string;
  period: string;
  family: string;
  kind: string;
  candidate: string;
  decision: string;
  sample: number;
  netDouble: number;
  signalNetDouble: number | null;
  deflatedSharpe: number | null;
  holmP: number | null;
  noProfitShare: number | null;
}

const studies = (root: string) => (existsSync(root) ? readdirSync(root).filter((name) => existsSync(join(root, name, "lock.json"))) : []);

/** "development 2021-01-01 to 2026-12-10": the name from the file, the dates from the record. */
function periodLabel(file: string, period: unknown): string {
  const name = file.slice("decision-".length, -".json".length);
  const dates = period as { start?: string; end?: string } | null;
  return dates && typeof dates === "object" && dates.start ? `${name} ${dates.start} to ${dates.end}` : name;
}

export function readDecisions(resultsRoot: string): DecisionRow[] {
  const rows: DecisionRow[] = [];
  for (const study of studies(resultsRoot)) {
    for (const file of readdirSync(join(resultsRoot, study)).filter((name) => name.startsWith("decision-"))) {
      const record = JSON.parse(readFileSync(join(resultsRoot, study, file), "utf8")) as StudyOutcome & { family: string; kind: string };
      for (const [candidate, { decision, evidence }] of Object.entries(record.candidates)) {
        rows.push({
          study, period: periodLabel(file, record.period as unknown), family: record.family, kind: record.kind, candidate, decision,
          sample: evidence.sample, netDouble: evidence.netDouble, signalNetDouble: evidence.signalNetDouble,
          deflatedSharpe: evidence.deflatedSharpe, holmP: evidence.holmP, noProfitShare: evidence.noProfitShare,
        });
      }
    }
  }
  return rows;
}

/** Problems found; empty when every result agrees with its lock and files. */
export function auditResults(resultsRoot: string, cacheRoot: string, repoRoot: string, isAncestor = gitIsAncestor(repoRoot)): string[] {
  const problems: string[] = [];
  for (const study of studies(resultsRoot)) {
    const directory = join(resultsRoot, study);
    const lock = JSON.parse(readFileSync(join(directory, "lock.json"), "utf8")) as StudyLock;
    const specPath = join(repoRoot, lock.specFile);
    if (!existsSync(specPath)) problems.push(`${study}: spec file ${lock.specFile} is gone`);
    else if (sha256(readFileSync(specPath)) !== lock.specSha256) problems.push(`${study}: spec changed after its first run`);
    for (const run of lock.runs) {
      if (!isAncestor(lock.specCommit, run.commit)) problems.push(`${study}: ${run.period} run at ${run.commit} does not follow the spec commit`);
    }
    for (const file of readdirSync(directory)) {
      const record = JSON.parse(readFileSync(join(directory, file), "utf8"));
      if (file.startsWith("decision-") && record.specSha256 !== lock.specSha256) problems.push(`${study}: ${file} was made with another spec`);
      const suffix = file.replace(/^report/, "").replace(/\.json$/, "");
      for (const [key, name] of [["tradesSha256", `trades${suffix}.json`], ["eventsSha256", `events${suffix}.json`]] as const) {
        if (!file.startsWith("report") || !record[key]) continue;
        const cached = join(cacheRoot, study, name);
        if (!existsSync(cached)) problems.push(`${study}: ${name} is not in the cache (hash kept in ${file})`);
        else if (sha256(readFileSync(cached)) !== record[key]) problems.push(`${study}: ${name} differs from the hash in ${file}`);
      }
    }
  }
  return problems;
}

function gitIsAncestor(repoRoot: string) {
  return (ancestor: string, commit: string) => {
    try {
      execFileSync("git", ["merge-base", "--is-ancestor", ancestor, commit], { cwd: repoRoot });
      return true;
    } catch {
      return false;
    }
  };
}
