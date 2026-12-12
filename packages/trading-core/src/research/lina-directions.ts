/**
 * What: Lina's research directions: what a hypothesis's direction is, when a direction closes,
 * how only the user reopens one, and how the remaining budget is shared between directions.
 * Why: Revision 5, section 12 (decision 8). Closing stops endless spending on a dead direction;
 * it means "not worth more budget now", never "this behaviour does not exist", and it changes
 * no trial or count.
 */
import type { BehaviourSpec, BehaviourValue, BehaviourCondition } from "./behaviour-spec.js";
import { LINA_RULES } from "./lina-rules.js";

export type InputFamily = "price" | "candle" | "volume" | "indicator" | "funding" | "open-interest";

const FAMILY: Record<string, InputFamily> = {
  open: "price", high: "price", low: "price", close: "price", return: "price",
  body_share: "candle", upper_wick: "candle", lower_wick: "candle", direction: "candle",
  run_length: "candle", engulfing: "candle", inside_bar: "candle", doji: "candle",
  volume: "volume", rel_volume: "volume",
  ema: "indicator", rsi: "indicator", atr: "indicator", volatility: "indicator",
  funding_last: "funding", funding_mean: "funding",
  oi_change: "open-interest",
};

function families(value: BehaviourValue, into: Set<InputFamily>) {
  if ("in" in value) into.add(FAMILY[value.in]);
  else if ("of" in value) families(value.of, into);
  else if ("left" in value) {
    families(value.left, into);
    families(value.right, into);
  }
}

function conditionFamilies(condition: BehaviourCondition, into: Set<InputFamily>) {
  if ("and" in condition) condition.and.forEach((part) => conditionFamilies(part, into));
  else {
    families(condition.left, into);
    families(condition.right, into);
  }
}

/**
 * A direction is a market, timeframe, input group and scope. The input group is the set of
 * input families its factors read (regime filters are not part of it).
 */
export function directionOf(spec: BehaviourSpec): string {
  const used = new Set<InputFamily>();
  for (const factor of spec.factors) for (const step of factor) conditionFamilies(step.when, used);
  const group = [...used].sort().join("+") || "none";
  return `${spec.market}/${spec.candles}/${group}/${"asset" in spec.scope ? "asset" : "universe"}`;
}

export interface DirectionBatch {
  /** Registered hypotheses of this direction in the batch. */
  registered: number;
  leads: number;
}

export interface DirectionClosure {
  direction: string;
  rulesVersion: string;
  trials: number;
  leads: number;
  reason: string;
  /** YYYY-MM-DD. */
  closedOn: string;
}

export interface DirectionReopening {
  direction: string;
  /** Only the user reopens a direction. */
  by: "USER" | string;
  /** The commit of the reopening record. */
  commit: string;
  evidence:
    | { kind: "NEW_INPUT"; description: string }
    | { kind: "NEW_DATA"; description: string }
    | { kind: "NEW_REPORT"; reportId: string; reportDate: string };
  /** YYYY-MM-DD. */
  reopenedOn: string;
}

/**
 * The closure Lina records, or undefined while the direction stays open: at least 24 registered
 * hypotheses, and its last two consecutive batches with hypotheses in it produced no lead.
 */
export function directionClosure(
  direction: string,
  batches: readonly DirectionBatch[],
  closedOn: string,
  rules = LINA_RULES,
): DirectionClosure | undefined {
  const active = batches.filter(({ registered }) => registered > 0);
  const trials = active.reduce((sum, { registered }) => sum + registered, 0);
  const leads = active.reduce((sum, batch) => sum + batch.leads, 0);
  const needed = rules.directions.closeAfterBatchesWithoutLead;
  const recent = active.slice(-needed);
  if (trials < rules.directions.closeAfterHypotheses || recent.length < needed || recent.some((batch) => batch.leads > 0)) {
    return undefined;
  }
  return {
    direction,
    rulesVersion: rules.version,
    trials,
    leads,
    reason: `${trials} registered hypotheses and no lead in the last ${needed} batches`,
    closedOn,
  };
}

/** Problems with a reopening record; empty when it reopens the direction. */
export function validateReopening(reopening: DirectionReopening, closure: DirectionClosure): string[] {
  const problems: string[] = [];
  if (reopening.direction !== closure.direction) problems.push("the record names another direction");
  if (reopening.by !== "USER") problems.push("only the user may reopen a direction");
  if (!/^[0-9a-f]{40}$/.test(reopening.commit)) problems.push("the record must be committed (a full git hash)");
  if (!(reopening.reopenedOn >= closure.closedOn)) problems.push("a direction is reopened after it was closed");
  const { evidence } = reopening;
  if (evidence.kind === "NEW_REPORT") {
    if (!(evidence.reportDate > closure.closedOn)) problems.push("the report must be dated after the closure");
    if (!evidence.reportId) problems.push("the report must be cited by id");
  } else if (evidence.kind === "NEW_INPUT" || evidence.kind === "NEW_DATA") {
    if (!evidence.description.trim()) problems.push("the new evidence must be described");
  } else {
    problems.push("evidence must be a new input, new data, or a report dated after the closure");
  }
  return problems;
}

/** Whether a direction is closed now: its latest closure has no valid reopening after it. */
export function isDirectionClosed(closures: readonly DirectionClosure[], reopenings: readonly DirectionReopening[]): boolean {
  const last = [...closures].sort((a, b) => a.closedOn.localeCompare(b.closedOn)).at(-1);
  if (!last) return false;
  return !reopenings.some((reopening) => validateReopening(reopening, last).length === 0);
}

export interface DirectionRecord {
  direction: string;
  trials: number;
  leads: number;
  inconclusive: number;
  rejected: number;
  /** Quinn's HIGH_COSTS and EXECUTION_DIFFICULTY reports about this direction. */
  costFeedback: number;
}

/**
 * Shares of the remaining budget for the open directions: untried directions first; priority
 * rises with leads and INCONCLUSIVE results and falls with rejections and cost feedback; no
 * direction takes more than 25% of what remains.
 */
export function allocateDirections(directions: readonly DirectionRecord[], remaining: number, cap = 0.25): Map<string, number> {
  const shares = new Map<string, number>();
  if (!directions.length || remaining <= 0) return shares;
  const untried = directions.filter(({ trials }) => trials === 0);
  const pool = untried.length ? untried : directions;
  const weight = (record: DirectionRecord) =>
    record.trials === 0
      ? 1
      : Math.max(0.05, 1 + (2 * record.leads + record.inconclusive - 0.5 * record.rejected - record.costFeedback) / record.trials);
  // Water-filling: give by weight, cap each at cap × remaining, hand what is left to the rest.
  let left = remaining;
  let open = pool.map((record) => ({ record, weight: weight(record) }));
  const limit = cap * remaining;
  while (open.length && left > 1e-9) {
    const total = open.reduce((sum, { weight: w }) => sum + w, 0);
    const capped = open.filter(({ record, weight: w }) => (shares.get(record.direction) ?? 0) + (left * w) / total >= limit);
    if (!capped.length) {
      for (const { record, weight: w } of open) shares.set(record.direction, (shares.get(record.direction) ?? 0) + (left * w) / total);
      left = 0;
      break;
    }
    for (const { record } of capped) {
      left -= limit - (shares.get(record.direction) ?? 0);
      shares.set(record.direction, limit);
    }
    open = open.filter((item) => !capped.includes(item));
  }
  return shares;
}
