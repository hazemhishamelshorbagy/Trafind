/**
 * What: Saves a study's trades with the standard metrics, for the account run and the
 * signal-only run, at each cost level.
 * Why: Studies 1 to 6 kept no trade list, so their profit factor and expectancy are lost.
 * From study 12 every study saves its results through this, and only for registered
 * candidates (docs/strategy-research.md, "Rules for every study").
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  deflatedSharpe,
  describeReturns,
  nullSharpeSpread,
  summarizeTradesBySide,
  type SharpeSample,
  type TradeOutcome,
} from "@trafind/trading-core";
import { isRegistered, trialCount } from "../research/candidates.js";

export interface StudyTrade extends TradeOutcome {
  symbol: string;
  entryTime: string;
  exitTime: string;
}

export interface StudyRun {
  candidate: string;
  /** For example "long term" or "2025-06 to 2025-12". */
  period: string;
  costs: "none" | "normal" | "double";
  /** "account" keeps the daily limit and drawdown lock; "signal" turns them off (signalOnly). */
  run: "account" | "signal";
  trades: StudyTrade[];
  /** Daily returns of the candidate's capital, for the Sharpe ratio. */
  dailyReturns: number[];
}

export interface StudyRunReport {
  candidate: string;
  period: string;
  costs: StudyRun["costs"];
  run: StudyRun["run"];
  metrics: ReturnType<typeof summarizeTradesBySide>;
  daily: SharpeSample | null;
  /** Null when the daily returns cannot give one (too few, or flat). */
  deflatedSharpe: number | null;
}

/**
 * The report of one run. `trials` counts every registered candidate, this study's included, and
 * `sharpeStd` the spread of the daily Sharpe ratios of this study's candidates.
 */
export function reportRun(run: StudyRun, trials: number, sharpeStd: number): StudyRunReport {
  let daily: SharpeSample | null = null;
  try {
    daily = describeReturns(run.dailyReturns);
  } catch {
    daily = null;
  }
  return {
    candidate: run.candidate,
    period: run.period,
    costs: run.costs,
    run: run.run,
    metrics: summarizeTradesBySide(run.trades),
    daily,
    deflatedSharpe: daily ? deflatedSharpe(daily, trials, sharpeStd) : null,
  };
}

/**
 * Spread of the daily Sharpe ratios for deflatedSharpe: of the double-cost account runs given,
 * and never below what luck alone gives (nullSharpeSpread), so a study with one candidate is
 * still deflated for every candidate ever tried.
 */
export function sharpeSpread(runs: readonly StudyRun[]): number {
  const judged = runs.filter(({ costs, run }) => costs === "double" && run === "account");
  const sharpes = judged.flatMap(({ dailyReturns }) => {
    try {
      return [describeReturns(dailyReturns).sharpe];
    } catch {
      return [];
    }
  });
  const lengths = judged.map(({ dailyReturns }) => dailyReturns.length).sort((x, y) => x - y);
  const floor = lengths.length && lengths[lengths.length >> 1] >= 2 ? nullSharpeSpread(lengths[lengths.length >> 1]) : 0;
  if (sharpes.length < 2) {
    return floor;
  }
  const mean = sharpes.reduce((sum, value) => sum + value, 0) / sharpes.length;
  return Math.max(floor, Math.sqrt(sharpes.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (sharpes.length - 1)));
}

export interface SaveStudyOptions {
  /** Neighbours are run only to show stability and need not be registered. */
  neighbours?: readonly string[];
  /** Where trades.json goes when the report is committed and the trades are not; defaults to `directory`. */
  tradesDirectory?: string;
  /** Added to both file names, e.g. "-development". */
  suffix?: string;
}

/**
 * Writes `report.json` (metrics, and the SHA-256 of the trade file) and `trades.json` (every trade).
 * Refuses a candidate missing from the register, so none is tried without being counted.
 */
export function saveStudyResults(
  directory: string,
  study: string,
  runs: readonly StudyRun[],
  { neighbours = [], tradesDirectory = directory, suffix = "" }: SaveStudyOptions = {},
): StudyRunReport[] {
  const missing = [...new Set(runs.map(({ candidate }) => candidate))].filter(
    (name) => !neighbours.includes(name) && !isRegistered(study, name),
  );
  if (missing.length) {
    throw new Error(`Register these candidates in research/candidates.ts first: ${missing.join(", ")}`);
  }
  const trials = trialCount();
  const spread = sharpeSpread(runs.filter(({ candidate }) => !neighbours.includes(candidate)));
  const reports = runs.map((run) => reportRun(run, trials, spread));
  const trades = JSON.stringify(runs.map(({ candidate, period, costs, run, trades: list }) => ({ candidate, period, costs, run, trades: list })));
  mkdirSync(directory, { recursive: true });
  mkdirSync(tradesDirectory, { recursive: true });
  const tradesFile = join(tradesDirectory, `trades${suffix}.json`);
  writeFileSync(tradesFile, trades);
  const tradesSha256 = createHash("sha256").update(trades).digest("hex");
  writeFileSync(
    join(directory, `report${suffix}.json`),
    JSON.stringify({ study, trials, sharpeSpread: spread, tradesSha256, reports }, null, 1),
  );
  return reports;
}
