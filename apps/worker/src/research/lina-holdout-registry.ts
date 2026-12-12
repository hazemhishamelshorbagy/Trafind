/**
 * What: Loads a holdout's registry from committed files: its latest evidence file, the user's
 * approval of it, forward test 1's reserved days, and the slices rounds have consumed.
 * Why: Revision 5, section 9 and decision 11: no unit is ELIGIBLE until the user has approved the
 * evidence in a committed file. Git, not the file's own word, shows that the approval is committed
 * and names the commit that added the evidence the user read.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  addDays,
  HoldoutRegistry,
  type ConsumedSlice,
  type EvidenceApproval,
  type HoldoutEvidence,
  type ReservedPeriod,
} from "@trafind/trading-core";
import { DATA_LEDGER } from "./data-ledger.js";
import { REPO_ROOT, RESULTS_ROOT } from "./paths.js";

export const HOLDOUTS_DIR = join(RESULTS_ROOT, "lina-holdouts");

/** Forward tests keep their days: RESERVED, never confirmation data. */
export function reservedPeriods(): ReservedPeriod[] {
  return DATA_LEDGER.filter(({ use }) => use === "FORWARD").map((entry) => ({
    market: entry.market === "SPOT" ? "SPOT" : "FUTURES",
    symbol: "*",
    start: entry.period.start,
    end: addDays(entry.period.end, -1),
    reason: `forward test ${entry.study}`,
  }));
}

export interface GitView {
  /** Commits that added the file, oldest first. */
  addedIn(file: string): string[];
  /** Whether the file is committed with no change since. */
  committedClean(file: string): boolean;
}

export const GIT: GitView = {
  addedIn(file) {
    const out = execFileSync("git", ["log", "--diff-filter=A", "--format=%H", "--", relative(REPO_ROOT, file)], { cwd: REPO_ROOT, encoding: "utf8" });
    return out.split("\n").filter(Boolean).reverse();
  },
  committedClean(file) {
    const path = relative(REPO_ROOT, file);
    const tracked = execFileSync("git", ["log", "-1", "--format=%H", "--", path], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain", "--", path], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
    return Boolean(tracked) && !dirty;
  },
};

export function latestEvidenceFile(holdout: string, dir = HOLDOUTS_DIR): string | undefined {
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((name) => name.startsWith(`${holdout}-evidence-`) && name.endsWith(".json")).sort();
  return files.length ? join(dir, files.at(-1)!) : undefined;
}

/** The registry, or the reasons none of its units can be ELIGIBLE yet. */
export function loadHoldoutRegistry(
  holdout: string,
  consumed: readonly ConsumedSlice[] = [],
  options: { dir?: string; git?: GitView } = {},
): { registry: HoldoutRegistry } | { problems: string[] } {
  const dir = options.dir ?? HOLDOUTS_DIR;
  const git = options.git ?? GIT;
  const evidenceFile = latestEvidenceFile(holdout, dir);
  if (!evidenceFile) return { problems: [`no evidence file for ${holdout}: run pnpm research:lina-exposure ${holdout}`] };
  const approvalFile = join(dir, `${holdout}-approval.json`);
  if (!existsSync(approvalFile)) return { problems: [`no approval of ${relative(dir, evidenceFile)}: the user commits ${holdout}-approval.json`] };
  const evidence = JSON.parse(readFileSync(evidenceFile, "utf8")) as HoldoutEvidence;
  const approval = JSON.parse(readFileSync(approvalFile, "utf8")) as EvidenceApproval;
  const problems: string[] = [];
  if (!git.committedClean(evidenceFile)) problems.push("the evidence file is not committed, or changed since");
  if (!git.committedClean(approvalFile)) problems.push("the approval file is not committed, or changed since");
  const added = git.addedIn(evidenceFile);
  if (!added.includes(approval.commit)) problems.push(`the approval names commit ${approval.commit}, which did not add the evidence file`);
  if (problems.length) return { problems };
  try {
    return { registry: new HoldoutRegistry(evidence, approval, consumed, reservedPeriods()) };
  } catch (error) {
    return { problems: [(error as Error).message] };
  }
}
