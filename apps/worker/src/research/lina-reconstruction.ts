/**
 * What: Rebuilds how many strategy trials Trafind has run so far, and checks whether any study
 * read the Spot holdout H1 (2018 to 2020). Pure functions; lina-c0-report.ts writes the files.
 * Why: Lina's DSR* counts every earlier trial (Revision 5, decision 10), and an INCOMPLETE
 * study counts four times its listed candidates (B5). H1 is only a holdout if nobody read it.
 */
import { LINA_RULES_V1 } from "@trafind/trading-core";
import type { Candidate } from "./candidates.js";

export type RecordState = "COMPLETE" | "INCOMPLETE";

export interface StudyRecord {
  study: string;
  state: RecordState;
  /** Why the record is judged complete or not, with its source. */
  reason: string;
}

/** Trials run outside any study, found in stored records (for example the office's backtests). */
export interface UnregisteredTrials {
  source: string;
  trials: number;
  note: string;
}

export interface TrialRow {
  study: string;
  state: RecordState;
  listed: number;
  counted: number;
  reason: string;
}

export interface TrialReconstruction {
  rows: TrialRow[];
  unregistered: UnregisteredTrials[];
  listed: number;
  /** N: what Lina's DSR* uses. */
  counted: number;
  /** N, 2N and 10N: DSR* is always reported at each. */
  sensitivity: number[];
}

export function reconstructTrials(
  candidates: readonly Candidate[],
  records: readonly StudyRecord[],
  unregistered: readonly UnregisteredTrials[],
  multiplier: number = LINA_RULES_V1.trials.incompleteStudyMultiplier,
): TrialReconstruction {
  const studies = [...new Set(candidates.map((candidate) => candidate.study))];
  const rows = studies.map((study): TrialRow => {
    const record = records.find((item) => item.study === study);
    if (!record) {
      throw new Error(`Study ${study} has no record state`);
    }
    const listed = candidates.filter((candidate) => candidate.study === study).length;
    return {
      study,
      state: record.state,
      listed,
      counted: record.state === "INCOMPLETE" ? listed * multiplier : listed,
      reason: record.reason,
    };
  });
  const extra = unregistered.reduce((sum, item) => sum + item.trials, 0);
  const counted = rows.reduce((sum, row) => sum + row.counted, 0) + extra;
  return {
    rows,
    unregistered: [...unregistered],
    listed: rows.reduce((sum, row) => sum + row.listed, 0) + extra,
    counted,
    sensitivity: LINA_RULES_V1.trials.sensitivity.map((factor) => factor * counted),
  };
}

/** One read of market data by a study, as far as the holdout check needs it. */
export interface DataRead {
  study: string;
  market: "SPOT" | "USD_M_FUTURES";
  start: string;
  /** Exclusive. */
  end: string;
  /** DEVELOPMENT, HIDDEN, MEASUREMENT, FORWARD, or WARM_UP for inputs before a period. */
  use: string;
  source: string;
}

export interface HoldoutOverlap {
  study: string;
  use: string;
  start: string;
  end: string;
  source: string;
}

/** Reads of `market` that fall inside [start, end] (end inclusive, as the holdouts are written). */
export function holdoutOverlaps(
  reads: readonly DataRead[],
  market: DataRead["market"],
  start: string,
  end: string,
): HoldoutOverlap[] {
  const endExclusive = new Date(Date.parse(end) + 86_400_000).toISOString().slice(0, 10);
  return reads
    .filter((read) => read.market === market && read.start < endExclusive && read.end > start)
    .map((read) => ({
      study: read.study,
      use: read.use,
      start: read.start > start ? read.start : start,
      end: read.end < endExclusive ? read.end : endExclusive,
      source: read.source,
    }));
}
