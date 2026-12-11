/**
 * What: Turns a candidate's evidence into ACCEPT, REJECT or INCONCLUSIVE by the spec's rules.
 * Why: The verdict is computed by code from rules fixed before the run, not by hand afterwards.
 * Exploratory work is capped at INCONCLUSIVE, so a lead is never presented as a confirmation.
 */
import type { StudyDecision, StudySpec } from "./study-spec.js";

/** What a run measured; null means not measured. */
export interface CandidateEvidence {
  /** Trades or independent events in the deciding period. */
  sample: number;
  /** Net result at double costs with the account's limits. */
  netDouble: number;
  /** Net result at double costs without them (the signal alone). */
  signalNetDouble: number | null;
  deflatedSharpe: number | null;
  holmP: number | null;
  noProfitShare: number | null;
  /** Net results at double costs of the neighbours. */
  neighbours: number[];
  withoutBestFive: number | null;
  /** False when data the study needs is missing or failed its checks. */
  dataComplete: boolean;
}

export interface CandidateDecision {
  decision: StudyDecision;
  /** Rules that failed, or why the decision is capped. */
  reasons: string[];
}

export function decideCandidate(spec: StudySpec, evidence: CandidateEvidence): CandidateDecision {
  const { rules } = spec;
  if (!evidence.dataComplete) return { decision: "INCONCLUSIVE", reasons: ["data missing or failed its checks"] };
  if (evidence.sample < spec.sampleMin) {
    return { decision: "INCONCLUSIVE", reasons: [`sample ${evidence.sample} below ${spec.sampleMin}`] };
  }
  if (!(evidence.netDouble > rules.minNetDouble)) {
    return { decision: "REJECT", reasons: [`net at double costs ${evidence.netDouble} not above ${rules.minNetDouble}`] };
  }
  const reasons: string[] = [];
  const check = (ok: boolean | null, text: string) => {
    if (ok === null) reasons.push(`${text}: not measured`);
    else if (!ok) reasons.push(text);
  };
  const measured = <T>(value: T | null, test: (value: T) => boolean) => (value === null ? null : test(value));
  if (rules.requireSignalOnlyProfit) check(measured(evidence.signalNetDouble, (v) => v > rules.minNetDouble), "signal-only run not profitable at double costs");
  if (rules.minDeflatedSharpe !== null) check(measured(evidence.deflatedSharpe, (v) => v >= rules.minDeflatedSharpe!), `deflated Sharpe below ${rules.minDeflatedSharpe}`);
  if (rules.maxHolmP !== null) check(measured(evidence.holmP, (v) => v <= rules.maxHolmP!), `Holm p above ${rules.maxHolmP}`);
  if (rules.maxNoProfitShare !== null) check(measured(evidence.noProfitShare, (v) => v <= rules.maxNoProfitShare!), `resamples without profit above ${rules.maxNoProfitShare}`);
  if (rules.neighboursSameSign && evidence.neighbours.some((value) => !(value > 0))) reasons.push("a neighbour is not profitable");
  if (rules.profitWithoutBestFive) check(measured(evidence.withoutBestFive, (v) => v > 0), "no profit without the best five trades");
  if (reasons.length) return { decision: "INCONCLUSIVE", reasons };
  if (spec.kind === "EXPLORATORY") return { decision: "INCONCLUSIVE", reasons: ["exploratory: a lead for a confirmatory study, not a confirmation"] };
  return { decision: "ACCEPT", reasons: [] };
}
