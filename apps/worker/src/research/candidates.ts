/**
 * What: Every strategy candidate ever tested here, by study, with its verdict.
 * Why: The more candidates are tried, the more likely one passes by luck. A new candidate is
 * added before its run (docs/strategy-research.md, "Rules for every study"), and a pass must
 * clear a deflated Sharpe ratio counted over all of them. Hindsight benchmarks are not counted.
 * Generated hypotheses are registered by committing their batch file (research/batches); they
 * are counted from then on, whatever became of them.
 */
import { batchStudyId, batchVerdicts, readBatches } from "./batch-files.js";
import { BATCHES_DIR, RESULTS_ROOT } from "./paths.js";

export type CandidateVerdict = "REJECTED" | "UNCLEAR" | "PASSED" | "CLOSED" | "RUNNING" | "NOT_RUN" | "FAILED";

export interface Candidate {
  /** "1" to "12" for the studies, "FT1" for forward test 1, "d-<batch>" for a discovery batch. */
  study: string;
  name: string;
  verdict: CandidateVerdict;
}

const each = (study: string, verdict: CandidateVerdict, names: string[]): Candidate[] =>
  names.map((name) => ({ study, name, verdict }));

const timeframes = (prefix: string, markets: string[], frames: string[]) =>
  markets.flatMap((market) => frames.map((frame) => `${prefix} ${market} ${frame}`));

/** Hand-written candidates, studies 1 to 12 and forward test 1. */
export const HAND_CANDIDATES: readonly Candidate[] = [
  ...each("1", "REJECTED", [
    "Breakout 20/10 4h",
    "Breakout 55/20 4h",
    "Breakout 20/10 1d",
    "Breakout 55/20 1d",
    "EMA cross 20/100 1d",
  ]),
  // Passed development and the hidden period; study 3 later found it unsteady.
  { study: "1", name: "EMA cross 20/100 4h", verdict: "PASSED" },
  ...each("2", "REJECTED", [
    "Funding fade 1h",
    "Open interest breakout 1h",
    "Flush reversal 1h",
    "Funding fade 4h",
    "Open interest breakout 4h",
    "Flush reversal 4h",
  ]),
  { study: "3", name: "EMA cross 20/100 4h, 2021 to 2024", verdict: "UNCLEAR" },
  { study: "4", name: "Long-only trend ensemble, 20 coins", verdict: "REJECTED" },
  ...each("5", "CLOSED", ["Funding carry always open", "Funding carry when it pays"]),
  ...each("6", "REJECTED", [
    ...timeframes("Strategy 1", ["Spot", "Futures"], ["15m", "1h", "4h"]),
    ...timeframes("Strategy 2", ["Spot", "Futures"], ["15m", "1h", "4h"]),
    ...timeframes("Strategy 2b", ["Spot", "Futures"], ["15m", "1h", "4h"]),
    "Strategy 3 Futures 4h",
    ...timeframes("Strategy 4", ["Spot", "Futures"], ["15m", "1h", "4h"]),
    ...timeframes("Strategy 5", ["Spot"], ["1h", "4h"]),
    ...timeframes("Strategy 5b", ["Spot"], ["1h", "4h"]),
  ]),
  ...each("7", "REJECTED", ["Strongest coins, equal shares", "Strongest coins, calmer"]),
  ...each("8", "UNCLEAR", ["Strong minus weak, both sides", "Strong minus weak, with the trend"]),
  { study: "9", name: "Futures grid as the user traded it", verdict: "REJECTED" },
  ...each("10", "REJECTED", ["Reversal daily", "Reversal weekly"]),
  ...each("11", "CLOSED", ["Funding carry always open, 20 coins", "Funding carry when it pays, 20 coins"]),
  { study: "12", name: "Own trend 30 days, weekly", verdict: "REJECTED" },
  ...each("FT1", "RUNNING", ["Idea A: strong minus weak, out after a stop", "Idea B: sell new contracts"]),
];

/** How many candidates a deflated Sharpe ratio must count: all registered, a new study's included. */
/** Every hypothesis of every committed batch, with its verdict so far. */
export function batchCandidates(batchesDir = BATCHES_DIR, resultsRoot = RESULTS_ROOT): Candidate[] {
  return readBatches(batchesDir).flatMap((batch) => {
    const verdicts = batchVerdicts(batch, resultsRoot);
    return batch.hypotheses.map(({ id }) => ({ study: batchStudyId(batch), name: id, verdict: verdicts[id] }));
  });
}

export const CANDIDATES: readonly Candidate[] = [...HAND_CANDIDATES, ...batchCandidates()];

export function trialCount(): number {
  return CANDIDATES.length;
}

export function isRegistered(study: string, name: string): boolean {
  return CANDIDATES.some((candidate) => candidate.study === study && candidate.name === name);
}
