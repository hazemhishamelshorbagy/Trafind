/**
 * What: Lina's hypothesis language (BehaviourSpec), its checks, its canonical form and id, and
 * how many candles it needs.
 * Why: Revision 5, section 4, phase C1. A hypothesis is JSON data in this form and never code.
 * Equivalent specs have one canonical form and so one id; the id includes the whole measurement
 * block, so a different metric, cost or test is a different hypothesis.
 */
import { createHash } from "node:crypto";
import { validateMeasurementBlock, type MeasurementBlock } from "./measurement-block.js";
import type { ResearchMarket } from "./study-spec.js";

export type BehaviourCandles = "1h" | "4h" | "1d";

/** Parameters come only from these ladders, so a search cannot tune them finely. */
export const BEHAVIOUR_LADDERS = Object.freeze({
  candles: Object.freeze([2, 3, 5, 6, 10, 14, 20, 30, 50, 100, 200]),
  horizon: Object.freeze([1, 2, 3, 6, 12, 24]),
  fundingEvents: Object.freeze([1, 3, 6, 9]),
  /** Candles allowed between two steps of a sequence. */
  stepWindow: Object.freeze([1, 10] as const),
});

const LIMITS = { depth: 3, comparisons: 4, steps: 3, factors: 2 } as const;
/** Indicators see this many times their period, so their value never depends on where a series starts. */
export const INDICATOR_WINDOW = 3;
/** Same-direction candles counted at most. */
export const RUN_CAP = 20;

export type PriceField = "open" | "high" | "low" | "close" | "volume";
export type CandleShape = "body_share" | "upper_wick" | "lower_wick" | "direction" | "run_length" | "engulfing" | "inside_bar" | "doji";
export type Indicator = "rel_volume" | "ema" | "rsi" | "atr" | "volatility";

export type BehaviourInput =
  | { in: PriceField }
  /** Close against the close n candles earlier, minus 1. */
  | { in: "return"; n: number }
  | { in: CandleShape }
  | { in: Indicator; n: number }
  /** Futures only: the last funding rate paid at or before the candle's close. */
  | { in: "funding_last" }
  /** Futures only: the mean of the last `events` funding rates. */
  | { in: "funding_mean"; events: number }
  /** Futures only: open interest against n candles earlier, minus 1, from restored times only. */
  | { in: "oi_change"; n: number };

export type BehaviourValue =
  | BehaviourInput
  | { const: number }
  | { op: "lag"; of: BehaviourValue; n: number }
  | { op: "diff" | "ratio"; left: BehaviourValue; right: BehaviourValue }
  | { op: "mean" | "min" | "max" | "std" | "zscore"; of: BehaviourValue; n: number }
  /** Share of the other coins whose value is lower at the same candle time, 0 to 1. */
  | { op: "rank"; of: BehaviourValue };

export type BehaviourCondition =
  | { cmp: ">" | "<"; left: BehaviourValue; right: BehaviourValue }
  | { and: BehaviourCondition[] };

export interface BehaviourStep {
  when: BehaviourCondition;
  /** Every step after the first: candles after the previous step, inclusive. */
  after?: { min: number; max: number };
}

export interface BehaviourRegime {
  trend?: "up" | "down";
  volatility?: "high" | "low";
  volume?: "high" | "low";
  /** Futures only. */
  funding?: "positive" | "negative" | "extreme";
}

export interface BehaviourSpec {
  version: 1;
  market: ResearchMarket;
  candles: BehaviourCandles;
  /** A point-in-time universe rule by name, or one asset. One asset never stands for the market. */
  scope: { universe: string } | { asset: string };
  /** "short" on Futures only. */
  side: "long" | "short";
  /** Candles held: entry at the next open, exit at the open `horizon` candles later. */
  horizon: number;
  /** One factor, or two registered factors joined by AND. A factor is one to three steps. */
  factors: BehaviourStep[][];
  regime?: BehaviourRegime;
  /** The two registered parents of a two-factor combination. */
  parents?: string[];
  measurement: MeasurementBlock;
}

const FUTURES_INPUTS = new Set(["funding_last", "funding_mean", "oi_change"]);
const PRICE_FIELDS = new Set(["open", "high", "low", "close", "volume"]);
const SHAPES = new Set(["body_share", "upper_wick", "lower_wick", "direction", "run_length", "engulfing", "inside_bar", "doji"]);
const INDICATORS = new Set(["rel_volume", "ema", "rsi", "atr", "volatility"]);
const ROLLING = new Set(["mean", "min", "max", "std", "zscore"]);

const keysOf = (value: object) => Object.keys(value).sort().join(",");
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const inLadder = (value: unknown, ladder: readonly number[]) => typeof value === "number" && ladder.includes(value);

interface Checker {
  market: ResearchMarket;
  asset: boolean;
  problems: string[];
}

/** Operator depth of a value: an input or constant is 0. */
export function valueDepth(value: BehaviourValue): number {
  if ("op" in value) {
    return 1 + Math.max(...("of" in value ? [valueDepth(value.of)] : [valueDepth(value.left), valueDepth(value.right)]));
  }
  return 0;
}

function checkInput(value: Record<string, unknown>, path: string, check: Checker) {
  const name = value.in;
  if (typeof name !== "string") {
    check.problems.push(`${path}: "in" must name an input`);
    return;
  }
  if (FUTURES_INPUTS.has(name) && check.market !== "USD_M_FUTURES") {
    check.problems.push(`${path}: "${name}" exists on Futures only`);
  }
  const expect = (keys: string, ok: boolean, what: string) => {
    if (keysOf(value) !== keys) check.problems.push(`${path}: "${name}" takes exactly ${keys}`);
    else if (!ok) check.problems.push(`${path}: ${what}`);
  };
  if (PRICE_FIELDS.has(name) || SHAPES.has(name) || name === "funding_last") expect("in", true, "");
  else if (name === "return" || name === "oi_change" || INDICATORS.has(name)) {
    expect("in,n", inLadder(value.n, BEHAVIOUR_LADDERS.candles), `"${name}" needs n from the candle ladder ${BEHAVIOUR_LADDERS.candles.join(", ")}`);
  } else if (name === "funding_mean") {
    expect("events,in", inLadder(value.events, BEHAVIOUR_LADDERS.fundingEvents), `"funding_mean" needs events from ${BEHAVIOUR_LADDERS.fundingEvents.join(", ")}`);
  } else check.problems.push(`${path}: unknown input "${name}" (no time-of-day, weekday or month inputs)`);
}

function checkValue(value: unknown, path: string, check: Checker) {
  if (!isObject(value)) {
    check.problems.push(`${path}: a value must be an object`);
    return;
  }
  if ("in" in value) return checkInput(value, path, check);
  if ("const" in value) {
    if (keysOf(value) !== "const" || typeof value.const !== "number" || !Number.isFinite(value.const)) {
      check.problems.push(`${path}: a constant is {const: <finite number>}`);
    }
    return;
  }
  const op = value.op;
  if (op === "lag" || (typeof op === "string" && ROLLING.has(op))) {
    if (keysOf(value) !== "n,of,op") check.problems.push(`${path}: "${op}" takes exactly of, n`);
    else if (!inLadder(value.n, BEHAVIOUR_LADDERS.candles)) check.problems.push(`${path}: "${op}" needs n from the candle ladder`);
    checkValue(value.of, `${path}.of`, check);
  } else if (op === "diff" || op === "ratio") {
    if (keysOf(value) !== "left,op,right") check.problems.push(`${path}: "${op}" takes exactly left, right`);
    checkValue(value.left, `${path}.left`, check);
    checkValue(value.right, `${path}.right`, check);
  } else if (op === "rank") {
    if (keysOf(value) !== "of,op") check.problems.push(`${path}: "rank" takes exactly of`);
    if (check.asset) check.problems.push(`${path}: "rank" compares coins, so it needs a universe`);
    checkValue(value.of, `${path}.of`, check);
  } else {
    check.problems.push(`${path}: a value is an input, a constant or an operator`);
  }
}

function checkCondition(condition: unknown, path: string, check: Checker, nested: boolean): number {
  if (!isObject(condition)) {
    check.problems.push(`${path}: a condition must be an object`);
    return 0;
  }
  if ("and" in condition) {
    if (nested) check.problems.push(`${path}: "and" cannot hold another "and"`);
    if (keysOf(condition) !== "and" || !Array.isArray(condition.and) || condition.and.length < 1) {
      check.problems.push(`${path}: "and" needs a list of at least one comparison`);
      return 0;
    }
    return condition.and.reduce<number>((sum, part, index) => sum + checkCondition(part, `${path}.and[${index}]`, check, true), 0);
  }
  if (keysOf(condition) !== "cmp,left,right" || (condition.cmp !== ">" && condition.cmp !== "<")) {
    check.problems.push(`${path}: a comparison is {cmp: ">" or "<", left, right}`);
    return 0;
  }
  for (const side of ["left", "right"] as const) {
    checkValue(condition[side], `${path}.${side}`, check);
    if (isObject(condition[side]) && check.problems.length === 0 && valueDepth(condition[side] as BehaviourValue) > LIMITS.depth) {
      check.problems.push(`${path}.${side}: operators nest at most ${LIMITS.depth} deep`);
    }
  }
  if (isObject(condition.left) && isObject(condition.right) && "const" in condition.left && "const" in condition.right) {
    check.problems.push(`${path}: compares two constants`);
  }
  return 1;
}

function checkRegime(regime: unknown, check: Checker) {
  if (!isObject(regime) || Object.keys(regime).length === 0) {
    check.problems.push("regime: when present, names at least one of trend, volatility, volume, funding");
    return;
  }
  const allowed: Record<string, readonly string[]> = {
    trend: ["up", "down"],
    volatility: ["high", "low"],
    volume: ["high", "low"],
    funding: ["positive", "negative", "extreme"],
  };
  for (const [key, value] of Object.entries(regime)) {
    if (!(key in allowed)) check.problems.push(`regime.${key}: unknown filter`);
    else if (!allowed[key].includes(value as string)) check.problems.push(`regime.${key}: one of ${allowed[key].join(", ")}`);
  }
  if ("funding" in regime && check.market !== "USD_M_FUTURES") check.problems.push("regime.funding: Futures only");
}

/** Problems with a spec; empty when it may be registered and compiled. Unknown keys are refused. */
export function validateBehaviourSpec(spec: unknown): string[] {
  if (!isObject(spec)) return ["spec: must be an object"];
  const problems: string[] = [];
  const optional = ["parents", "regime"].filter((key) => key in spec);
  const expected = ["candles", "factors", "horizon", "market", "measurement", "scope", "side", "version", ...optional].sort().join(",");
  if (keysOf(spec) !== expected) {
    problems.push(`spec: takes exactly version, market, candles, scope, side, horizon, factors, measurement, and optionally regime, parents`);
  }
  if (spec.version !== 1) problems.push("version: must be 1");
  const market = spec.market as ResearchMarket;
  if (market !== "SPOT" && market !== "USD_M_FUTURES") {
    problems.push("market: SPOT or USD_M_FUTURES");
    return problems;
  }
  if (!["1h", "4h", "1d"].includes(spec.candles as string)) problems.push("candles: 1h, 4h or 1d");
  const scope = spec.scope;
  const asset = isObject(scope) && keysOf(scope) === "asset" && typeof scope.asset === "string" && /^[A-Z0-9]{2,20}$/.test(scope.asset);
  const universe = isObject(scope) && keysOf(scope) === "universe" && typeof scope.universe === "string" && /^[a-z0-9-]{3,60}$/.test(scope.universe);
  if (!asset && !universe) problems.push("scope: {universe: <rule name>} or {asset: <symbol>}");
  if (spec.side !== "long" && spec.side !== "short") problems.push("side: long or short");
  if (spec.side === "short" && market !== "USD_M_FUTURES") problems.push("side: short exists on Futures only");
  if (!inLadder(spec.horizon, BEHAVIOUR_LADDERS.horizon)) problems.push(`horizon: one of ${BEHAVIOUR_LADDERS.horizon.join(", ")}`);

  const check: Checker = { market, asset, problems };
  const factors = spec.factors;
  if (!Array.isArray(factors) || factors.length < 1 || factors.length > LIMITS.factors) {
    problems.push(`factors: one factor, or two joined by AND`);
  } else {
    factors.forEach((factor, f) => {
      if (!Array.isArray(factor) || factor.length < 1 || factor.length > LIMITS.steps) {
        problems.push(`factors[${f}]: one to ${LIMITS.steps} steps`);
        return;
      }
      factor.forEach((step: unknown, s) => {
        const path = `factors[${f}][${s}]`;
        if (!isObject(step)) {
          problems.push(`${path}: a step must be an object`);
          return;
        }
        if (keysOf(step) !== (s === 0 ? "when" : "after,when")) {
          problems.push(s === 0 ? `${path}: the first step takes only "when"` : `${path}: a later step takes "when" and "after"`);
        }
        if (s > 0) {
          const after = step.after;
          const [low, high] = BEHAVIOUR_LADDERS.stepWindow;
          const ok = isObject(after) && keysOf(after) === "max,min" && Number.isInteger(after.min) && Number.isInteger(after.max) &&
            (after.min as number) >= low && (after.max as number) <= high && (after.min as number) <= (after.max as number);
          if (!ok) problems.push(`${path}.after: {min, max}, whole candles from ${low} to ${high}, min at most max`);
        }
        const comparisons = checkCondition(step.when, `${path}.when`, check, false);
        if (comparisons > LIMITS.comparisons) problems.push(`${path}.when: at most ${LIMITS.comparisons} comparisons`);
      });
    });
  }
  if ("regime" in spec) checkRegime(spec.regime, check);
  const combination = Array.isArray(factors) && factors.length === 2;
  if (combination) {
    const parents = spec.parents;
    if (!Array.isArray(parents) || parents.length !== 2 || new Set(parents).size !== 2 || !parents.every((id) => typeof id === "string" && /^h-[0-9a-f]{12}$/.test(id))) {
      problems.push("parents: a combination names its two registered parents, h-<12 hex>");
    }
  } else if ("parents" in spec) {
    problems.push("parents: only a two-factor combination has parents");
  }
  problems.push(...validateMeasurementBlock(spec.measurement, market));
  return problems;
}

/** Throws with every problem when the spec is not valid. */
export function assertBehaviourSpec(spec: unknown): asserts spec is BehaviourSpec {
  const problems = validateBehaviourSpec(spec);
  if (problems.length) throw new Error(`Invalid BehaviourSpec:\n- ${problems.join("\n- ")}`);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** One form for equal comparisons: "a < b" becomes "b > a", and "and" lists are flat and sorted. */
function canonicalCondition(condition: BehaviourCondition): BehaviourCondition {
  if ("and" in condition) {
    const parts = condition.and.map(canonicalCondition).sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b)));
    const unique = parts.filter((part, index) => index === 0 || canonicalJson(part) !== canonicalJson(parts[index - 1]));
    return unique.length === 1 ? unique[0] : { and: unique };
  }
  return condition.cmp === "<" ? { cmp: ">", left: condition.right, right: condition.left } : condition;
}

/** The spec in its one canonical form: equivalent specs give the same string. */
export function canonicalBehaviourSpec(spec: BehaviourSpec): string {
  const factors = spec.factors
    .map((factor) => factor.map((step) => ({ ...step, when: canonicalCondition(step.when) })))
    .sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b)));
  const regime = spec.regime && Object.keys(spec.regime).length ? spec.regime : undefined;
  return canonicalJson({
    ...spec,
    factors,
    regime,
    parents: spec.parents ? [...spec.parents].sort() : undefined,
  });
}

/** The hypothesis id: "h-" and the first 12 hex digits of the canonical form's SHA-256. */
export function behaviourSpecId(spec: BehaviourSpec): string {
  return `h-${createHash("sha256").update(canonicalBehaviourSpec(spec)).digest("hex").slice(0, 12)}`;
}

/** The regime filters as comparisons on past candles, fixed in rules v1. */
export const REGIME_RULES: Readonly<Record<string, BehaviourCondition>> = Object.freeze({
  "trend:up": { cmp: ">", left: { in: "close" }, right: { in: "ema", n: 200 } },
  "trend:down": { cmp: "<", left: { in: "close" }, right: { in: "ema", n: 200 } },
  "volatility:high": { cmp: ">", left: { in: "volatility", n: 20 }, right: { op: "mean", of: { in: "volatility", n: 20 }, n: 100 } },
  "volatility:low": { cmp: "<", left: { in: "volatility", n: 20 }, right: { op: "mean", of: { in: "volatility", n: 20 }, n: 100 } },
  "volume:high": { cmp: ">", left: { in: "rel_volume", n: 20 }, right: { const: 1 } },
  "volume:low": { cmp: "<", left: { in: "rel_volume", n: 20 }, right: { const: 1 } },
  "funding:positive": { cmp: ">", left: { in: "funding_mean", events: 3 }, right: { const: 0 } },
  "funding:negative": { cmp: "<", left: { in: "funding_mean", events: 3 }, right: { const: 0 } },
});
/** |mean of the last 3 funding rates| above this is "extreme" (0.05% per event). */
export const EXTREME_FUNDING = 0.0005;

/** Candles a value needs at a candle, counting that candle. */
export function valueHistory(value: BehaviourValue): number {
  if ("const" in value) return 1;
  if ("in" in value) {
    switch (value.in) {
      case "return":
      case "oi_change":
        return value.n + 1;
      case "rel_volume":
      case "volatility":
        return value.n + 1;
      case "ema":
      case "rsi":
      case "atr":
        return INDICATOR_WINDOW * value.n + 1;
      case "engulfing":
      case "inside_bar":
        return 2;
      case "run_length":
        return RUN_CAP;
      default:
        return 1;
    }
  }
  if ((value as { op: string }).op === "abs") return valueHistory((value as { of: BehaviourValue }).of);
  switch (value.op) {
    case "lag":
      return valueHistory(value.of) + value.n;
    case "diff":
    case "ratio":
      return Math.max(valueHistory(value.left), valueHistory(value.right));
    case "rank":
      return valueHistory(value.of);
    default:
      return valueHistory(value.of) + value.n - 1;
  }
}

export function conditionHistory(condition: BehaviourCondition): number {
  return "and" in condition
    ? Math.max(...condition.and.map(conditionHistory))
    : Math.max(valueHistory(condition.left), valueHistory(condition.right));
}

function regimeConditions(regime: BehaviourRegime | undefined): BehaviourCondition[] {
  if (!regime) return [];
  return Object.entries(regime).map(([key, value]) =>
    key === "funding" && value === "extreme"
      ? // Internal only: specs cannot use "abs"; the compiler knows it for this rule.
        { cmp: ">", left: { op: "abs", of: { in: "funding_mean", events: 3 } } as unknown as BehaviourValue, right: { const: EXTREME_FUNDING } }
      : REGIME_RULES[`${key}:${value}`],
  );
}

/**
 * Candles the spec needs, ending with the signal candle: the longest value, plus the windows a
 * sequence may reach back over. Every value the compiler computes stays inside this window.
 */
export function behaviourSpecLookback(spec: BehaviourSpec): number {
  const factorHistory = (factor: BehaviourStep[]) =>
    Math.max(
      ...factor.map((step, index) =>
        conditionHistory(step.when) + factor.slice(index + 1).reduce((sum, later) => sum + (later.after?.max ?? 0), 0),
      ),
    );
  return Math.max(...spec.factors.map(factorHistory), ...regimeConditions(spec.regime).map(conditionHistory));
}

export { regimeConditions as behaviourRegimeConditions };
