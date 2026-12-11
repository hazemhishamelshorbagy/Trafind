/**
 * What: A declarative strategy (StrategySpec), its validation, its canonical form, and the
 * compiler that turns it into the engine's Strategy.
 * Why: Discovery engine stage A. Generated ideas, from a grid or an AI, are data in this format
 * and never code. The compiled strategy runs on hourly candles through processPaperCandle like
 * every other strategy, so fills, costs, stops and risk limits stay in one code path.
 *
 * Semantics: at each decision time the spec's conditions give the side wanted until the next
 * decision (long, short or none). Every hour the strategy moves the account toward that side:
 * it closes a position on the wrong side, and opens one (with its stop) when flat. A change of
 * side therefore takes two hours, because one signal never closes and reverses.
 */
import type { Candle, PositionSide, Strategy, TradingSignal } from "../backtesting/backtest.types.js";
import { intervalDurationMs } from "../config/candle-intervals.js";
import { aggregateCandles } from "../paper/signal-candles.js";
import type { ResearchMarket } from "./study-spec.js";
import { featureHistory, featureValue, LATER_FEATURES, type Feature } from "./features.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type SpecCandles = "1h" | "4h" | "1d";

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { left: Feature; op: ">" | "<" | "crossesAbove" | "crossesBelow"; right: Feature | number };

export type StopRule = { percent: number } | { atr: { period: number; multiple: number } };

export interface StrategySpec {
  version: 1;
  /** Candles the features are computed on, built from the hourly candles the account trades. */
  candles: SpecCandles;
  /** Decide at every close of those candles, or at each Sunday's daily close (UTC). */
  decideEvery: "candle" | "week";
  /** Candles of `candles` the features see, ending at the decision; fixed, so every run agrees. */
  lookback: number;
  long?: Condition;
  /** Futures only. */
  short?: Condition;
  /** Required: the engine opens nothing without a stop. */
  stop: StopRule;
  /** Hours after a decision in which a flat account may enter; omitted, any time until the next. */
  entryWindowHours?: number;
}

const LIMITS = { lookback: [2, 500], comparisons: 6, depth: 3, stopPercent: [0.005, 0.9], atrMultiple: [0.5, 10] } as const;

const isWhole = (value: unknown, low: number, high: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
const keysOf = (value: object) => Object.keys(value).sort().join(",");

function checkFeature(feature: unknown, lookback: number, path: string, problems: string[]) {
  if (typeof feature !== "object" || feature === null || !("f" in feature)) {
    problems.push(`${path}: a feature needs "f"`);
    return;
  }
  const { f } = feature as { f: unknown };
  if ((LATER_FEATURES as readonly unknown[]).includes(f)) {
    problems.push(`${path}: feature "${String(f)}" is not supported yet`);
    return;
  }
  const expected: Record<string, string> = { close: "f", return: "candles,f", ema: "f,period", rsi: "f,period", atr: "f,period", volatility: "candles,f" };
  if (typeof f !== "string" || !(f in expected)) {
    problems.push(`${path}: unknown feature "${String(f)}"`);
    return;
  }
  if (keysOf(feature) !== expected[f]) {
    problems.push(`${path}: feature "${f}" takes exactly ${expected[f]}`);
    return;
  }
  const typed = feature as Feature;
  const size = "candles" in typed ? typed.candles : "period" in typed ? typed.period : 1;
  if (typed.f !== "close" && !isWhole(size, typed.f === "return" ? 1 : 2, 1_000)) {
    problems.push(`${path}: "${typed.f}" needs a whole number of candles`);
    return;
  }
  if (featureHistory(typed) > lookback) {
    problems.push(`${path}: "${typed.f}" needs ${featureHistory(typed)} candles, more than the lookback of ${lookback}`);
  }
}

function checkCondition(condition: unknown, lookback: number, path: string, depth: number, problems: string[]): number {
  if (typeof condition !== "object" || condition === null) {
    problems.push(`${path}: a condition must be an object`);
    return 0;
  }
  if (depth > LIMITS.depth) {
    problems.push(`${path}: conditions nest at most ${LIMITS.depth} deep`);
    return 0;
  }
  const keys = keysOf(condition);
  if (keys === "all" || keys === "any") {
    const parts = (condition as Record<string, unknown>)[keys];
    if (!Array.isArray(parts) || parts.length < 1) {
      problems.push(`${path}.${keys}: needs at least one condition`);
      return 0;
    }
    return parts.reduce<number>((sum, part, index) => sum + checkCondition(part, lookback, `${path}.${keys}[${index}]`, depth + 1, problems), 0);
  }
  if (keys !== "left,op,right") {
    problems.push(`${path}: a condition is {all}, {any} or {left, op, right}`);
    return 0;
  }
  const { left, op, right } = condition as { left: unknown; op: unknown; right: unknown };
  if (op !== ">" && op !== "<" && op !== "crossesAbove" && op !== "crossesBelow") {
    problems.push(`${path}.op: unknown operator "${String(op)}"`);
  }
  checkFeature(left, lookback, `${path}.left`, problems);
  if (typeof right === "number") {
    if (!Number.isFinite(right)) problems.push(`${path}.right: must be a finite number`);
  } else {
    checkFeature(right, lookback, `${path}.right`, problems);
  }
  return 1;
}

/** Problems with a spec for `market`; empty when it may be compiled. Unknown keys are refused. */
export function validateStrategySpec(spec: unknown, market: ResearchMarket): string[] {
  const problems: string[] = [];
  if (typeof spec !== "object" || spec === null) {
    return ["a spec must be an object"];
  }
  const s = spec as Record<string, unknown>;
  const allowed = new Set(["version", "candles", "decideEvery", "lookback", "long", "short", "stop", "entryWindowHours"]);
  for (const key of Object.keys(s)) {
    if (!allowed.has(key)) problems.push(`unknown field "${key}"`);
  }
  if (s.version !== 1) problems.push("version must be 1");
  if (s.candles !== "1h" && s.candles !== "4h" && s.candles !== "1d") problems.push('candles must be "1h", "4h" or "1d"');
  if (s.decideEvery !== "candle" && s.decideEvery !== "week") problems.push('decideEvery must be "candle" or "week"');
  if (s.decideEvery === "week" && s.candles !== "1d") problems.push('deciding every week needs "1d" candles');
  if (!isWhole(s.lookback, LIMITS.lookback[0], LIMITS.lookback[1])) {
    problems.push(`lookback must be a whole number from ${LIMITS.lookback[0]} to ${LIMITS.lookback[1]}`);
  }
  const lookback = typeof s.lookback === "number" ? s.lookback : 0;
  if (s.long === undefined && s.short === undefined) problems.push("a spec needs a long or a short condition");
  if (s.short !== undefined && market !== "USD_M_FUTURES") problems.push("shorts are Futures only");
  for (const side of ["long", "short"] as const) {
    if (s[side] !== undefined && checkCondition(s[side], lookback, side, 1, problems) > LIMITS.comparisons) {
      problems.push(`${side}: at most ${LIMITS.comparisons} comparisons`);
    }
  }
  const stop = s.stop as Record<string, unknown> | undefined;
  if (typeof stop !== "object" || stop === null) {
    problems.push("a stop is required");
  } else if (keysOf(stop) === "percent") {
    const value = stop.percent;
    if (typeof value !== "number" || !(value >= LIMITS.stopPercent[0] && value <= LIMITS.stopPercent[1])) {
      problems.push(`stop.percent must be from ${LIMITS.stopPercent[0]} to ${LIMITS.stopPercent[1]}`);
    }
  } else if (keysOf(stop) === "atr") {
    const atr = stop.atr as Record<string, unknown> | undefined;
    if (typeof atr !== "object" || atr === null || keysOf(atr) !== "multiple,period") {
      problems.push("stop.atr takes exactly period and multiple");
    } else {
      if (!isWhole(atr.period, 2, Math.max(2, lookback - 1))) problems.push("stop.atr.period must fit the lookback");
      if (typeof atr.multiple !== "number" || !(atr.multiple >= LIMITS.atrMultiple[0] && atr.multiple <= LIMITS.atrMultiple[1])) {
        problems.push(`stop.atr.multiple must be from ${LIMITS.atrMultiple[0]} to ${LIMITS.atrMultiple[1]}`);
      }
    }
  } else {
    problems.push("stop is {percent} or {atr}");
  }
  if (s.entryWindowHours !== undefined && !isWhole(s.entryWindowHours, 1, 24 * 7)) {
    problems.push("entryWindowHours must be a whole number of hours, 1 to 168");
  }
  return problems;
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalValue);
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b));
    const result: Record<string, unknown> = {};
    for (const [key, item] of entries) {
      const canonical = canonicalValue(item);
      // The order of the parts of {all} and {any} does not change the idea.
      result[key] = (key === "all" || key === "any") && Array.isArray(canonical)
        ? [...canonical].sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))
        : canonical;
    }
    return result;
  }
  return value;
}

/** One string for one idea: keys sorted, {all} and {any} in a fixed order. Hash it to de-duplicate. */
export function canonicalSpec(spec: StrategySpec): string {
  return JSON.stringify(canonicalValue(spec));
}

/** Hourly candles the compiled strategy needs: the lookback, the last decision's age, and a spare candle. */
export function specHourlyLookback(spec: StrategySpec): number {
  const hours = intervalDurationMs(spec.candles) / HOUR_MS;
  const holdHours = spec.decideEvery === "week" ? 7 * 24 : hours;
  return (spec.lookback + 1) * hours + holdHours;
}

/** The latest decision time (a closeTime) at or before `time`, an hourly candle's closeTime. */
export function lastDecisionTime(spec: StrategySpec, time: number): number {
  const end = time + 1;
  if (spec.decideEvery === "week") {
    const dayEnd = end - (end % DAY_MS);
    const weekday = new Date(dayEnd - 1).getUTCDay();
    return dayEnd - weekday * DAY_MS - 1;
  }
  const length = intervalDurationMs(spec.candles);
  return end - (end % length) - 1;
}

type Side = Exclude<PositionSide, "FLAT">;
interface Decision {
  time: number;
  side: PositionSide;
  /** Distance of the stop from the entry price, for an ATR stop. */
  stopDistance?: number;
}

function conditionHolds(condition: Condition, candles: readonly Candle[], durationMs: number): boolean {
  if ("all" in condition) return condition.all.every((part) => conditionHolds(part, candles, durationMs));
  if ("any" in condition) return condition.any.some((part) => conditionHolds(part, candles, durationMs));
  const last = candles.length - 1;
  const value = (side: Feature | number, index: number) => (typeof side === "number" ? side : featureValue(side, candles, index, durationMs));
  const left = value(condition.left, last);
  const right = value(condition.right, last);
  if (left === undefined || right === undefined) return false;
  if (condition.op === ">") return left > right;
  if (condition.op === "<") return left < right;
  const leftBefore = value(condition.left, last - 1);
  const rightBefore = value(condition.right, last - 1);
  if (leftBefore === undefined || rightBefore === undefined) return false;
  return condition.op === "crossesAbove" ? leftBefore <= rightBefore && left > right : leftBefore >= rightBefore && left < right;
}

/**
 * The engine's Strategy for a valid spec; throws with the problems otherwise. Give it the market
 * so a Spot spec can never short.
 */
export function compileStrategy(spec: StrategySpec, market: ResearchMarket, name = "Generated strategy"): Strategy {
  const problems = validateStrategySpec(spec, market);
  if (problems.length) {
    throw new Error(`Invalid strategy spec: ${problems.join("; ")}`);
  }
  const durationMs = intervalDurationMs(spec.candles);
  const holdMs = spec.decideEvery === "week" ? 7 * DAY_MS : durationMs;
  let memo: Decision | undefined;

  const decide = (hourly: readonly Candle[], time: number): Decision => {
    const upTo = hourly.filter(({ closeTime }) => closeTime.getTime() <= time);
    const built = spec.candles === "1h" ? upTo : aggregateCandles(upTo, spec.candles);
    if (built.at(-1)?.closeTime.getTime() !== time) {
      return { time, side: "FLAT" };
    }
    const candles = built.slice(-spec.lookback);
    const long = spec.long !== undefined && conditionHolds(spec.long, candles, durationMs);
    const short = spec.short !== undefined && conditionHolds(spec.short, candles, durationMs);
    const side: PositionSide = long === short ? "FLAT" : long ? "LONG" : "SHORT";
    if (side === "FLAT" || !("atr" in spec.stop)) {
      return { time, side };
    }
    const atr = featureValue({ f: "atr", period: spec.stop.atr.period }, candles, candles.length - 1, durationMs);
    // No ATR yet means no stop distance, so no entry.
    return atr === undefined ? { time, side: "FLAT" } : { time, side, stopDistance: atr * spec.stop.atr.multiple };
  };

  const stopFor = (side: Side, price: number, decision: Decision) => {
    const distance = "percent" in spec.stop ? price * spec.stop.percent : decision.stopDistance!;
    return side === "LONG" ? price - distance : price + distance;
  };

  return {
    name,
    minimumCandles: 1,
    lookbackCandles: specHourlyLookback(spec),
    analyze(candles: Candle[], position: PositionSide = "FLAT"): TradingSignal {
      const { close, closeTime } = candles[candles.length - 1];
      const now = closeTime.getTime();
      const time = lastDecisionTime(spec, now);
      if (memo?.time !== time) {
        memo = now - time < holdMs ? decide(candles, time) : { time, side: "FLAT" };
      }
      const wanted = memo.side;
      if (wanted === position) {
        return { action: "HOLD", reason: "Signal unchanged" };
      }
      if (position !== "FLAT") {
        return { action: position === "LONG" ? "SELL" : "BUY", reason: "Signal ended" };
      }
      if (wanted === "FLAT") {
        return { action: "HOLD", reason: "No signal" };
      }
      if (spec.entryWindowHours !== undefined && now - time > spec.entryWindowHours * HOUR_MS) {
        return { action: "HOLD", reason: "Entry window passed" };
      }
      return wanted === "LONG"
        ? { action: "BUY", reason: "Long condition", stopLoss: stopFor("LONG", close, memo) }
        : { action: "SELL", reason: "Short condition", stopLoss: stopFor("SHORT", close, memo) };
    },
  };
}
