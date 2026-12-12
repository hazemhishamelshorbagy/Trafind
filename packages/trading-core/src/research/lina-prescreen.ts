/**
 * What: Lina's pre-screen: the checks a proposed hypothesis passes before it may be registered
 * as a trial (testable, data, lookahead, duplicate, near duplicate, material change, lineage,
 * direction), and the hypothesis-level summary that is all a proposer may read.
 * Why: Revision 5, section 8. The pre-screen reads definitions and event counts, never
 * outcomes: its inputs have no returns in them. A proposer reads summaries only, so it cannot
 * aim a spec at favourable units (section 7).
 */
import type { SpecSeries } from "./behaviour-compiler.js";
import { behaviourSpecSignals } from "./behaviour-compiler.js";
import { behaviourSpecId, behaviourSpecLookback, validateBehaviourSpec, type BehaviourSpec } from "./behaviour-spec.js";
import { allowedUnits, type DataUnit, type LineageKind, type RootRecord } from "./lina-lineage.js";

/** Event counts of one spec, and nothing about outcomes. */
export interface EventCounter {
  /** Distinct UTC days with a signal, inside these units. */
  eventDays(units: readonly DataUnit[]): number;
  /** Every signal on discovery days, as "symbol@time", for near-duplicate checks. */
  eventSet(): ReadonlySet<string>;
}

/**
 * An event counter from a panel: signals only. `unitOf` names a signal's unit (block and
 * symbol, or block and month), or undefined outside the discovery history.
 */
export function specEventCounter(
  spec: BehaviourSpec,
  series: readonly SpecSeries[],
  unitOf: (symbol: string, time: number) => DataUnit | undefined,
  isMember?: (symbol: string, time: number) => boolean,
): EventCounter {
  const signals = behaviourSpecSignals(spec, series, isMember);
  const days = new Map<DataUnit, Set<string>>();
  const events = new Set<string>();
  series.forEach(({ symbol, candles }, s) => {
    for (const index of signals[s]) {
      const time = candles[index].openTime.getTime();
      const unit = unitOf(symbol, time);
      if (unit === undefined) continue;
      events.add(`${symbol}@${time}`);
      (days.get(unit) ?? days.set(unit, new Set()).get(unit)!).add(new Date(time).toISOString().slice(0, 10));
    }
  });
  return {
    eventDays(units) {
      const distinct = new Set<string>();
      for (const unit of units) for (const day of days.get(unit) ?? []) distinct.add(day);
      return distinct.size;
    },
    eventSet: () => events,
  };
}

/**
 * Lookahead guard: the signals up to each checkpoint are the same when every later candle,
 * funding and open interest row is removed.
 */
export function signalsIgnoreTheFuture(spec: BehaviourSpec, series: readonly SpecSeries[], checkpoints = 6): boolean {
  const full = behaviourSpecSignals(spec, series);
  const length = Math.min(...series.map(({ candles }) => candles.length));
  const lookback = behaviourSpecLookback(spec);
  if (length <= lookback) return true;
  for (let k = 1; k <= checkpoints; k++) {
    const index = lookback + Math.floor(((length - 1 - lookback) * k) / checkpoints);
    const cut = series.map(({ symbol, candles, funding, openInterest }) => {
      const close = candles[Math.min(index, candles.length - 1)].closeTime.getTime();
      return {
        symbol,
        candles: candles.filter(({ closeTime }) => closeTime.getTime() <= close),
        funding: funding?.filter(([time]) => time <= close),
        openInterest: openInterest?.filter(([time]) => time <= close),
      };
    });
    const partial = behaviourSpecSignals(spec, cut);
    for (let s = 0; s < series.length; s++) {
      const expected = full[s].filter((signal) => signal < cut[s].candles.length);
      if (JSON.stringify(partial[s]) !== JSON.stringify(expected)) return false;
    }
  }
  return true;
}

/** Hypotheses compared for near duplicates: same market, timeframe, side, horizon and scope kind. */
export function comparisonClass(spec: BehaviourSpec): string {
  return `${spec.market}/${spec.candles}/${spec.side}/${spec.horizon}/${"asset" in spec.scope ? `asset:${spec.scope.asset}` : `universe:${spec.scope.universe}`}`;
}

export function jaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (!left.size && !right.size) return 1;
  let both = 0;
  for (const item of left) if (right.has(item)) both++;
  return both / (left.size + right.size - both);
}

export const NEAR_DUPLICATE_JACCARD = 0.8;

export type PreScreenState = "READY" | "REFUSED" | "DUPLICATE" | "NEAR_DUPLICATE" | "DEFERRED_SAMPLE" | "DIRECTION_CLOSED";

export interface EarlierHypothesis {
  id: string;
  spec: BehaviourSpec;
  events: ReadonlySet<string>;
}

export interface PreScreenInput {
  spec: unknown;
  lineage: {
    kind: LineageKind;
    roots: readonly RootRecord[];
    /** Units any member of these lineages has measured. */
    measuredByLineage: ReadonlySet<DataUnit>;
    /** The parents' specs; a descendant or combination must differ from each. */
    parents: readonly BehaviourSpec[];
    /** What the proposer says changed. */
    change?: string;
  };
  /** Every earlier hypothesis of the campaign, whatever its state. */
  earlier: readonly EarlierHypothesis[];
  /** Missing inputs for this market and the allowed units, if any. */
  missingData: (spec: BehaviourSpec) => string[];
  /** A short panel to run the lookahead guard on. */
  sample: readonly SpecSeries[];
  events: (spec: BehaviourSpec) => EventCounter;
  directionClosed: (spec: BehaviourSpec) => boolean;
  minEventDays: number;
}

export interface PreScreenResult {
  state: PreScreenState;
  reasons: string[];
  id?: string;
  /** The units it may be measured on, when READY, and the retries it uses. */
  units?: DataUnit[];
  usesRetryOf?: string[];
  eventDays?: number;
}

/** Section 8's checks, in its order; the first that fails decides the state. */
export function preScreen(input: PreScreenInput): PreScreenResult {
  const problems = validateBehaviourSpec(input.spec);
  if (problems.length) return { state: "REFUSED", reasons: problems.map((problem) => `testable: ${problem}`) };
  const spec = input.spec as BehaviourSpec;
  const id = behaviourSpecId(spec);

  const missing = input.missingData(spec);
  if (missing.length) return { state: "REFUSED", id, reasons: missing.map((problem) => `data: ${problem}`) };

  if (!signalsIgnoreTheFuture(spec, input.sample)) return { state: "REFUSED", id, reasons: ["lookahead: signals change when later data is removed"] };

  const same = input.earlier.find((other) => other.id === id || behaviourSpecId(other.spec) === id);
  if (same) return { state: "DUPLICATE", id, reasons: [`duplicate of ${same.id}: same canonical form`] };

  const counter = input.events(spec);
  const events = counter.eventSet();
  const kin = comparisonClass(spec);
  for (const other of input.earlier) {
    if (comparisonClass(other.spec) !== kin) continue;
    const overlap = jaccard(events, other.events);
    if (overlap >= NEAR_DUPLICATE_JACCARD) {
      return { state: "NEAR_DUPLICATE", id, reasons: [`near duplicate of ${other.id}: Jaccard ${overlap.toFixed(3)} of their events`] };
    }
  }

  if (input.lineage.kind !== "root") {
    if (!input.lineage.change?.trim()) return { state: "REFUSED", id, reasons: ["material change: a descendant must state what changed"] };
    const same = input.lineage.parents.find((parent) => behaviourSpecId(parent) === id);
    if (same) return { state: "REFUSED", id, reasons: ["material change: its canonical form equals a parent's"] };
  }

  const allowed = allowedUnits(input.lineage.kind, input.lineage.roots, input.lineage.measuredByLineage);
  if ("deferred" in allowed) return { state: "DEFERRED_SAMPLE", id, reasons: [`lineage: ${allowed.deferred}`] };
  const eventDays = counter.eventDays(allowed.units);
  if (eventDays < input.minEventDays) {
    return { state: "DEFERRED_SAMPLE", id, eventDays, reasons: [`lineage: ${eventDays} event-days in its allowed units, fewer than ${input.minEventDays}`] };
  }

  if (input.directionClosed(spec)) return { state: "DIRECTION_CLOSED", id, reasons: ["direction: closed; only the user may reopen it"] };

  return { state: "READY", id, reasons: [], units: allowed.units, usesRetryOf: allowed.usesRetryOf, eventDays };
}

/** What a hypothesis's measurement holds; per-unit results stay with the runner. */
export interface MeasuredHypothesis {
  id: string;
  state: string;
  direction: string;
  eventDays: number;
  meanExcess: number;
  p: number;
  perUnit: Readonly<Record<DataUnit, { eventDays: number; meanExcess: number }>>;
}

export interface HypothesisSummary {
  id: string;
  state: string;
  direction: string;
  eventDays: number;
  meanExcess: number;
  p: number;
}

/** The only view of a result a proposer gets: hypothesis-level numbers, no unit. */
export function summarizeForProposer({ id, state, direction, eventDays, meanExcess, p }: MeasuredHypothesis): HypothesisSummary {
  return { id, state, direction, eventDays, meanExcess, p };
}
