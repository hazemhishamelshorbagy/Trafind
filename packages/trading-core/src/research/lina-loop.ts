/**
 * What: The pure parts of Lina's autonomous loop (phase C5a): the two proposers (a frozen grid of
 * roots, and one horizon mutation per lead), how a batch's slots are shared between directions,
 * the hypothesis states a batch ends with, and the rules that stop the loop.
 * Why: Revision 5, sections 3, 10 and 12. Proposers read hypothesis-level summaries only, never a
 * unit's outcome; allocation tries untried directions first and gives no direction more than a
 * quarter of a batch; the loop stops on every limit, and OVERDRAWN starts nothing new.
 */
import { BEHAVIOUR_LADDERS, behaviourSpecId, type BehaviourCondition, type BehaviourSpec, type BehaviourValue } from "./behaviour-spec.js";
import { allocateDirections, directionOf, type DirectionRecord } from "./lina-directions.js";
import { available, type LedgerState } from "./lina-ledger.js";
import type { HypothesisSummary } from "./lina-prescreen.js";
import { LINA_RULES } from "./lina-rules.js";
import type { MeasurementBlock } from "./measurement-block.js";

export interface Proposal {
  spec: BehaviourSpec;
  name: string;
  proposer: string;
  kind: "root" | "descendant";
  /** A descendant's parent, which is also its root here. */
  parent?: string;
  /** What changed from the parent, as the proposer states it. */
  change?: string;
}

type Side = "long" | "short";
const input = (name: string, n?: number): BehaviourValue => (n === undefined ? { in: name } : { in: name, n }) as BehaviourValue;
const constant = (value: number): BehaviourValue => ({ const: value });
const above = (left: BehaviourValue, value: number): BehaviourCondition => ({ cmp: ">", left, right: constant(value) });
const below = (left: BehaviourValue, value: number): BehaviourCondition => ({ cmp: "<", left, right: constant(value) });
const both = (...parts: BehaviourCondition[]): BehaviourCondition => ({ and: parts });
const rank = (of: BehaviourValue): BehaviourValue => ({ op: "rank", of });
const ratio = (left: BehaviourValue, right: BehaviourValue): BehaviourValue => ({ op: "ratio", left, right });

/** The grid's ideas: name, side, horizon and condition; every one is a root on 1h candles. */
const GRID_V1_IDEAS: readonly [string, Side, number, BehaviourCondition][] = [
  // Candle shapes.
  ["six or more rising candles in a row", "short", 6, above(input("run_length"), 5.5)],
  ["six or more falling candles in a row", "long", 6, below(input("run_length"), -5.5)],
  ["four rising candles in a row", "long", 3, above(input("run_length"), 3.5)],
  ["four falling candles in a row", "short", 3, below(input("run_length"), -3.5)],
  ["long lower wick", "long", 6, above(input("lower_wick"), 0.6)],
  ["long upper wick", "short", 6, above(input("upper_wick"), 0.6)],
  ["bullish engulfing candle", "long", 6, above(input("engulfing"), 0.5)],
  ["bearish engulfing candle", "short", 6, below(input("engulfing"), -0.5)],
  ["full-bodied rising candle", "long", 3, both(above(input("body_share"), 0.8), above(input("direction"), 0))],
  ["full-bodied falling candle", "short", 3, both(above(input("body_share"), 0.8), below(input("direction"), 0))],
  // Indicators.
  ["6-hour RSI below 20", "long", 3, below(input("rsi", 6), 20)],
  ["6-hour RSI above 80", "short", 3, above(input("rsi", 6), 80)],
  ["30-hour RSI below 30", "long", 24, below(input("rsi", 30), 30)],
  ["30-hour RSI above 70", "short", 24, above(input("rsi", 30), 70)],
  ["14-hour RSI below 20", "long", 12, below(input("rsi", 14), 20)],
  ["14-hour RSI above 80", "short", 12, above(input("rsi", 14), 80)],
  // Price against its average.
  ["close 5% below its 50-hour EMA", "long", 12, below(ratio(input("close"), input("ema", 50)), 0.95)],
  ["close 5% above its 50-hour EMA", "short", 12, above(ratio(input("close"), input("ema", 50)), 1.05)],
  ["close 10% below its 200-hour EMA", "long", 24, below(ratio(input("close"), input("ema", 200)), 0.9)],
  ["close 10% above its 200-hour EMA", "short", 24, above(ratio(input("close"), input("ema", 200)), 1.1)],
  // Price.
  ["5-hour return below -3%", "long", 3, below(input("return", 5), -0.03)],
  ["5-hour return above 3%", "short", 3, above(input("return", 5), 0.03)],
  ["50-hour return below -10%", "long", 24, below(input("return", 50), -0.1)],
  ["50-hour return above 15%", "short", 24, above(input("return", 50), 0.15)],
  ["5-hour return in the bottom tenth of the coins", "long", 6, below(rank(input("return", 5)), 0.1)],
  ["5-hour return in the top tenth of the coins", "short", 6, above(rank(input("return", 5)), 0.9)],
  // Volume.
  ["volume five times its 20-hour mean", "long", 6, above(input("rel_volume", 20), 5)],
  ["volume three times its 50-hour mean", "short", 12, above(input("rel_volume", 50), 3)],
  // Funding.
  ["last funding below -0.05%", "long", 24, below(input("funding_last"), -0.0005)],
  ["mean of the last 9 funding rates above 0.03%", "short", 24, above({ in: "funding_mean", events: 9 }, 0.0003)],
  // Price with volume.
  ["5-hour drop of 5% on three times the volume", "long", 6, both(below(input("return", 5), -0.05), above(input("rel_volume", 20), 3))],
  ["5-hour rise of 5% on three times the volume", "short", 6, both(above(input("return", 5), 0.05), above(input("rel_volume", 20), 3))],
];

/** Proposer grid-v1: frozen roots, in a fixed order. */
export function gridProposals(base: { market: BehaviourSpec["market"]; scope: BehaviourSpec["scope"]; measurement: MeasurementBlock }): Proposal[] {
  return GRID_V1_IDEAS.map(([name, side, horizon, when]) => ({
    spec: { version: 1, market: base.market, candles: "1h", scope: base.scope, side, horizon, factors: [[{ when }]], measurement: base.measurement },
    name,
    proposer: "grid-v1",
    kind: "root",
  }));
}

/** The next horizon on the ladder; the one below for the longest. */
export function mutatedHorizon(horizon: number): number {
  const ladder = BEHAVIOUR_LADDERS.horizon;
  const index = ladder.indexOf(horizon);
  return index < ladder.length - 1 ? ladder[index + 1] : ladder[index - 1];
}

/**
 * Proposer mutation-v1: for each lead root, one descendant that holds twice as long (or shorter
 * at the longest horizon). It reads hypothesis-level summaries and the specs only.
 */
export function mutationProposals(summaries: readonly HypothesisSummary[], specs: ReadonlyMap<string, { spec: BehaviourSpec; name: string; kind: string }>): Proposal[] {
  const proposals: Proposal[] = [];
  for (const summary of summaries) {
    const parent = specs.get(summary.id);
    if (summary.state !== "LEAD" || !parent || parent.kind !== "root") continue;
    const horizon = mutatedHorizon(parent.spec.horizon);
    proposals.push({
      spec: { ...parent.spec, horizon },
      name: `${parent.name}, held ${horizon} hours`,
      proposer: "mutation-v1",
      kind: "descendant",
      parent: summary.id,
      change: `horizon ${parent.spec.horizon} to ${horizon}`,
    });
  }
  return proposals;
}

/**
 * Whole slots of one batch for each direction: untried directions first; the rest by
 * allocateDirections' weights; no direction gets more than a quarter of the batch (at least one
 * slot), nor more than it has proposals for.
 */
export function batchSlots(records: readonly DirectionRecord[], proposalsPer: ReadonlyMap<string, number>, slots: number): Map<string, number> {
  const given = new Map<string, number>();
  const cap = Math.max(1, Math.floor(slots / 4));
  const room = ({ direction }: DirectionRecord) => (given.get(direction) ?? 0) < Math.min(cap, proposalsPer.get(direction) ?? 0);
  for (let slot = 0; slot < slots; slot++) {
    const untried = records.filter((record) => record.trials === 0 && room(record));
    const pool = untried.length ? untried : records.filter(room);
    if (!pool.length) break;
    const weights = allocateDirections(pool, 1, 1);
    // Weighted round robin: the direction furthest below its share gets the slot; ties by name.
    const [pick] = [...pool].sort(
      (a, b) =>
        ((given.get(a.direction) ?? 0) + 1) / (weights.get(a.direction) ?? 1e-9) - ((given.get(b.direction) ?? 0) + 1) / (weights.get(b.direction) ?? 1e-9) ||
        a.direction.localeCompare(b.direction),
    );
    given.set(pick.direction, (given.get(pick.direction) ?? 0) + 1);
  }
  return given;
}

export type HypothesisOutcome = "LEAD" | "REJECTED" | "INCONCLUSIVE" | "FAILED";

/** A measured hypothesis's state: too few event-days is INCONCLUSIVE, not REJECTED. */
export function outcomeOf(input: { failed: boolean; lead: boolean; eventDays: number }, rules = LINA_RULES): HypothesisOutcome {
  if (input.failed) return "FAILED";
  if (input.lead) return "LEAD";
  return input.eventDays < rules.discovery.minEventDays ? "INCONCLUSIVE" : "REJECTED";
}

/** Why the loop may not start another batch, or undefined. */
export function loopStop(state: LedgerState, batchesUsed: number, maxBatches: number, estimateMinutes: number): string | undefined {
  if (state.overdrawn) return "the campaign is OVERDRAWN: it starts nothing new";
  if (batchesUsed >= maxBatches) return `all ${maxBatches} batches are used: discovery has ended`;
  if (available(state, "trials") < 1) return "no trial is left in the budget";
  if (available(state, "executions") < 1) return "no execution is left in the budget";
  if (available(state, "runtime") < estimateMinutes) return "the runtime left is below one run's estimate";
  return undefined;
}

/** How many hypotheses the next batch may hold under the budget. */
export function batchCapacity(state: LedgerState, maxBatchSize: number, estimateMinutes: number): number {
  return Math.max(
    0,
    Math.min(maxBatchSize, available(state, "trials"), available(state, "executions"), Math.floor(available(state, "runtime") / estimateMinutes)),
  );
}

/** A proposal's id and direction, for planning. */
export const proposalKey = (proposal: Proposal) => ({ id: behaviourSpecId(proposal.spec), direction: directionOf(proposal.spec) });

export interface CampaignLimitsRaise {
  trials: number;
  executions: number;
  runtimeMinutes: number;
  dataRequests: number;
  approvedBy: "USER";
  approvedOn: string;
  reason: string;
}

export interface CampaignLimitsFile {
  campaign: string;
  raises: CampaignLimitsRaise[];
}

/** Problems with a limits file; limits only rise, only the user raises them, and data stays 0. */
export function validateLimitsFile(file: CampaignLimitsFile, campaign: { id: string; limits: { trials: number; executions: number; runtimeMinutes: number } }): string[] {
  const problems: string[] = [];
  if (file.campaign !== campaign.id) problems.push(`the file names campaign ${file.campaign}`);
  let previous = { trials: campaign.limits.trials, executions: campaign.limits.executions, runtimeMinutes: campaign.limits.runtimeMinutes, approvedOn: "" };
  file.raises.forEach((raise, index) => {
    const label = `raise ${index + 1}`;
    if (raise.approvedBy !== "USER") problems.push(`${label}: only the user raises limits`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raise.approvedOn ?? "") || raise.approvedOn < previous.approvedOn) problems.push(`${label}: needs a date, in order`);
    if (!raise.reason?.trim()) problems.push(`${label}: needs a reason`);
    if (raise.dataRequests !== 0) problems.push(`${label}: Lina makes no data requests`);
    for (const kind of ["trials", "executions", "runtimeMinutes"] as const) {
      if (!Number.isInteger(raise[kind]) || raise[kind] < previous[kind]) problems.push(`${label}: ${kind} must be a whole number, never lowered`);
    }
    previous = { ...raise };
  });
  return problems;
}
