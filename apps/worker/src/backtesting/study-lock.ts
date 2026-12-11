/**
 * What: Ties a study's runs to its committed rules: the spec and the candidate register must be
 * committed and unchanged, the spec's hash is recorded on the first run, and a hidden period
 * runs once.
 * Why: Nothing else proves a run used the rules committed before it. A changed spec is a new
 * study, never a repeat of the old one.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface StudyLock {
  study: string;
  specFile: string;
  specSha256: string;
  /** Commit that last changed the spec before the first run. */
  specCommit: string;
  runs: { period: "development" | "hidden"; at: string; commit: string }[];
}

/** Git access, replaced in tests. */
export interface GitAccess {
  /** Files among `paths` with uncommitted changes. */
  dirty(paths: string[]): string[];
  /** Last commit that changed `path`, or "" if it was never committed. */
  lastCommit(path: string): string;
  /** The commit checked out now. */
  head(): string;
}

export function realGit(cwd: string): GitAccess {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  return {
    dirty: (paths) => git("status", "--porcelain", "--", ...paths).split("\n").filter(Boolean).map((line) => line.slice(3)),
    lastCommit: (path) => git("log", "-1", "--format=%H", "--", path),
    head: () => git("rev-parse", "HEAD"),
  };
}

export const sha256 = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

/**
 * Checks the rules before a run and returns the lock to save after it. Throws, and runs
 * nothing, when a rule is broken.
 */
export function prepareLock(options: {
  study: string;
  specFile: string;
  registerFile: string;
  resultsDirectory: string;
  period: "development" | "hidden";
  git: GitAccess;
  /** Directory the repository-relative paths start from. */
  repoRoot?: string;
}): StudyLock {
  const { study, specFile, registerFile, resultsDirectory, period, git, repoRoot = process.cwd() } = options;
  const dirty = git.dirty([specFile, registerFile]);
  if (dirty.length) throw new Error(`Commit the rules before running: ${dirty.join(", ")}`);
  const specCommit = git.lastCommit(specFile);
  if (!specCommit) throw new Error(`${specFile} has never been committed`);
  if (!git.lastCommit(registerFile)) throw new Error(`${registerFile} has never been committed`);
  const specSha256 = sha256(readFileSync(join(repoRoot, specFile)));
  const lockFile = join(resultsDirectory, "lock.json");
  const lock: StudyLock = existsSync(lockFile)
    ? JSON.parse(readFileSync(lockFile, "utf8"))
    : { study, specFile, specSha256, specCommit, runs: [] };
  if (lock.specSha256 !== specSha256) {
    throw new Error("The spec changed after its first run: register the change as a new study");
  }
  if (period === "hidden" && lock.runs.some((run) => run.period === "hidden")) {
    throw new Error("The hidden period has already been run once");
  }
  if (period === "hidden" && !lock.runs.some((run) => run.period === "development")) {
    throw new Error("Run the development period first");
  }
  return { ...lock, runs: [...lock.runs, { period, at: new Date().toISOString(), commit: git.head() }] };
}

export function saveLock(resultsDirectory: string, lock: StudyLock) {
  mkdirSync(resultsDirectory, { recursive: true });
  writeFileSync(join(resultsDirectory, "lock.json"), JSON.stringify(lock, null, 1));
}
