/**
 * What: Turns a BehaviourSpec into signals and measured events: the compiler for Lina's
 * hypotheses, with each event measured as a 1x isolated position against the universe baseline.
 * Why: Revision 5, phase C1. Every value at a candle is computed only from that candle and the
 * `lookback - 1` before it (funding and open interest only up to its close), so no hypothesis
 * can see the future, and a value never depends on where a series starts. Entry is at the next
 * open, as measureBehaviour does.
 */
import type { Candle } from "../backtesting/backtest.types.js";
import { intervalDurationMs } from "../config/candle-intervals.js";
import type { Behaviour, BehaviourSeries, EventSide } from "./behaviour.js";
import {
  assertBehaviourSpec,
  behaviourRegimeConditions,
  behaviourSpecId,
  behaviourSpecLookback,
  INDICATOR_WINDOW,
  RUN_CAP,
  type BehaviourCondition,
  type BehaviourSpec,
  type BehaviourStep,
  type BehaviourValue,
} from "./behaviour-spec.js";
import { featureValue, type Feature } from "./features.js";
import { measureIsolated } from "./measurement-block.js";
import type { StudyPeriod } from "./study-spec.js";

const DAY_MS = 86_400_000;
/** Funding older than this at a candle's close counts as missing. */
const FUNDING_STALE_MS = 3 * DAY_MS;

export interface SpecSeries extends BehaviourSeries {
  /** Open interest [time ms, amount], oldest first, at restored archive times only. Futures. */
  openInterest?: readonly (readonly [number, number])[];
}

type Num = number | undefined;

/** Last index whose time is at or before `time`, or -1. */
function lastAtOrBefore(rows: readonly (readonly [number, number])[], time: number): number {
  let low = 0;
  let high = rows.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (rows[middle][0] <= time) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

const direction = (candle: Candle) => Math.sign(candle.close - candle.open);
const range = (candle: Candle) => candle.high - candle.low;

/** Values of one panel of series; every value is cached per series, node and candle. */
class Panel {
  private readonly caches: Map<object, Num[]>[];
  private readonly computed: Map<object, Uint8Array>[];
  private readonly byTime: Map<number, number>[];

  constructor(
    readonly series: readonly SpecSeries[],
    readonly durationMs: number,
    readonly isMember: (symbol: string, time: number) => boolean,
  ) {
    this.caches = series.map(() => new Map());
    this.computed = series.map(() => new Map());
    this.byTime = series.map(({ candles }) => new Map(candles.map((candle, index) => [candle.openTime.getTime(), index])));
  }

  value(node: BehaviourValue, s: number, j: number): Num {
    if (j < 0) return undefined;
    let cache = this.caches[s].get(node);
    let done = this.computed[s].get(node);
    if (!cache || !done) {
      cache = new Array(this.series[s].candles.length);
      done = new Uint8Array(this.series[s].candles.length);
      this.caches[s].set(node, cache);
      this.computed[s].set(node, done);
    }
    if (!done[j]) {
      cache[j] = this.compute(node, s, j);
      done[j] = 1;
    }
    return cache[j];
  }

  private window(node: BehaviourValue, s: number, j: number, n: number): number[] | undefined {
    const values: number[] = [];
    for (let k = j - n + 1; k <= j; k++) {
      const value = this.value(node, s, k);
      if (value === undefined) return undefined;
      values.push(value);
    }
    return values;
  }

  private compute(node: BehaviourValue, s: number, j: number): Num {
    const { candles } = this.series[s];
    if ("const" in node) return node.const;
    if ("in" in node) return this.input(node, s, j, candles);
    const op = (node as { op: string }).op;
    if (op === "abs") {
      const inner = this.value((node as unknown as { of: BehaviourValue }).of, s, j);
      return inner === undefined ? undefined : Math.abs(inner);
    }
    switch (node.op) {
      case "lag":
        return this.value(node.of, s, j - node.n);
      case "diff":
      case "ratio": {
        const left = this.value(node.left, s, j);
        const right = this.value(node.right, s, j);
        if (left === undefined || right === undefined) return undefined;
        if (node.op === "diff") return left - right;
        return right === 0 ? undefined : left / right;
      }
      case "rank": {
        const own = this.value(node.of, s, j);
        if (own === undefined) return undefined;
        const time = candles[j].openTime.getTime();
        let lower = 0;
        let others = 0;
        this.series.forEach((other, q) => {
          if (q === s || !this.isMember(other.symbol, time)) return;
          const index = this.byTime[q].get(time);
          if (index === undefined) return;
          const value = this.value(node.of, q, index);
          if (value === undefined) return;
          others++;
          if (value < own) lower++;
        });
        return others ? lower / others : undefined;
      }
      default: {
        const values = this.window(node.of, s, j, node.n);
        if (!values) return undefined;
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        if (node.op === "mean") return mean;
        if (node.op === "min") return Math.min(...values);
        if (node.op === "max") return Math.max(...values);
        const std = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
        if (node.op === "std") return std;
        return std > 0 ? (values[values.length - 1] - mean) / std : undefined;
      }
    }
  }

  private input(node: Extract<BehaviourValue, { in: string }>, s: number, j: number, candles: readonly Candle[]): Num {
    const candle = candles[j];
    const consecutive = (back: number) =>
      j - back >= 0 && candle.openTime.getTime() - candles[j - back].openTime.getTime() === back * this.durationMs;
    switch (node.in) {
      case "open":
      case "high":
      case "low":
      case "close":
      case "volume":
        return candle[node.in];
      case "return":
        return consecutive(node.n) && candles[j - node.n].close > 0 ? candle.close / candles[j - node.n].close - 1 : undefined;
      case "body_share":
        return range(candle) > 0 ? Math.abs(candle.close - candle.open) / range(candle) : 0;
      case "upper_wick":
        return range(candle) > 0 ? (candle.high - Math.max(candle.open, candle.close)) / range(candle) : 0;
      case "lower_wick":
        return range(candle) > 0 ? (Math.min(candle.open, candle.close) - candle.low) / range(candle) : 0;
      case "direction":
        return direction(candle);
      case "doji":
        return range(candle) > 0 && Math.abs(candle.close - candle.open) / range(candle) < 0.1 ? 1 : 0;
      case "run_length": {
        const side = direction(candle);
        if (side === 0) return 0;
        let run = 1;
        while (run < RUN_CAP && consecutive(run) && direction(candles[j - run]) === side) run++;
        return side * run;
      }
      case "engulfing": {
        if (!consecutive(1)) return undefined;
        const previous = candles[j - 1];
        if (direction(previous) < 0 && direction(candle) > 0 && candle.open <= previous.close && candle.close >= previous.open) return 1;
        if (direction(previous) > 0 && direction(candle) < 0 && candle.open >= previous.close && candle.close <= previous.open) return -1;
        return 0;
      }
      case "inside_bar": {
        if (!consecutive(1)) return undefined;
        const previous = candles[j - 1];
        return candle.high < previous.high && candle.low > previous.low ? 1 : 0;
      }
      case "rel_volume": {
        if (!consecutive(node.n)) return undefined;
        let sum = 0;
        for (let k = j - node.n; k < j; k++) sum += candles[k].volume;
        return sum > 0 ? candle.volume / (sum / node.n) : undefined;
      }
      case "ema":
      case "rsi":
      case "atr":
      case "volatility": {
        const size = node.in === "volatility" ? node.n + 1 : INDICATOR_WINDOW * node.n + 1;
        if (!consecutive(size - 1)) return undefined;
        const window = candles.slice(j - size + 1, j + 1);
        const feature: Feature = node.in === "volatility" ? { f: "volatility", candles: node.n } : { f: node.in, period: node.n };
        const value = featureValue(feature, window, window.length - 1, this.durationMs);
        return value !== undefined && Number.isFinite(value) ? value : undefined;
      }
      case "funding_last":
      case "funding_mean": {
        const rows = this.series[s].funding ?? [];
        const close = candle.closeTime.getTime();
        const last = lastAtOrBefore(rows, close);
        if (last < 0 || close - rows[last][0] > FUNDING_STALE_MS) return undefined;
        if (node.in === "funding_last") return rows[last][1];
        if (last + 1 < node.events) return undefined;
        let sum = 0;
        for (let k = last - node.events + 1; k <= last; k++) sum += rows[k][1];
        return sum / node.events;
      }
      case "oi_change": {
        if (!consecutive(node.n)) return undefined;
        const at = (index: number) => {
          const rows = this.series[s].openInterest ?? [];
          const close = candles[index].closeTime.getTime();
          const last = lastAtOrBefore(rows, close);
          // Open interest has gaps; a value older than one candle is missing, never carried.
          return last >= 0 && close - rows[last][0] < this.durationMs ? rows[last][1] : undefined;
        };
        const now = at(j);
        const before = at(j - node.n);
        return now !== undefined && before !== undefined && before > 0 ? now / before - 1 : undefined;
      }
    }
  }

  holds(condition: BehaviourCondition, s: number, j: number): boolean {
    if ("and" in condition) return condition.and.every((part) => this.holds(part, s, j));
    const left = this.value(condition.left, s, j);
    const right = this.value(condition.right, s, j);
    if (left === undefined || right === undefined) return false;
    return condition.cmp === ">" ? left > right : left < right;
  }

  /** Whether the factor's last step is true at j, with every earlier step inside its window. */
  factorAt(factor: BehaviourStep[], s: number, j: number): boolean {
    const reach = (step: number, at: number): boolean => {
      if (at < 0 || !this.holds(factor[step].when, s, at)) return false;
      if (step === 0) return true;
      const { min, max } = factor[step].after!;
      for (let back = min; back <= max; back++) if (reach(step - 1, at - back)) return true;
      return false;
    };
    return reach(factor.length - 1, j);
  }
}

function signalsOf(spec: BehaviourSpec, panel: Panel, s: number, j: number, lookback: number, regime: BehaviourCondition[]): boolean {
  if (j < lookback - 1) return false;
  return spec.factors.every((factor) => panel.factorAt(factor, s, j)) && regime.every((condition) => panel.holds(condition, s, j));
}

/** Whether the spec reads only candles, so it fits the single-coin Behaviour interface. */
export function readsOnlyCandles(spec: BehaviourSpec): boolean {
  const text = JSON.stringify([spec.factors, behaviourRegimeConditions(spec.regime)]);
  return !/"(funding_last|funding_mean|oi_change)"|"op":"rank"/.test(text);
}

/**
 * The spec as the existing Behaviour interface: its detector sees exactly `lookback` candles
 * ending with the signal candle. Specs that read funding, open interest or other coins need
 * the panel, so they are measured with measureBehaviourSpec instead.
 */
export function compileBehaviourSpec(spec: BehaviourSpec, durationMs = intervalDurationMs(spec.candles)): Behaviour {
  assertBehaviourSpec(spec);
  if (!readsOnlyCandles(spec)) {
    throw new Error("This spec reads funding, open interest or other coins; use measureBehaviourSpec");
  }
  const lookback = behaviourSpecLookback(spec);
  const regime = behaviourRegimeConditions(spec.regime);
  const side: EventSide = spec.side === "long" ? 1 : -1;
  return {
    name: behaviourSpecId(spec),
    lookback,
    horizon: spec.horizon,
    detect(history) {
      const panel = new Panel([{ symbol: "", candles: history }], durationMs, () => true);
      return signalsOf(spec, panel, 0, history.length - 1, lookback, regime) ? side : 0;
    },
  };
}

/** Indexes of signal candles of one series, computed on the whole panel. */
export function behaviourSpecSignals(
  spec: BehaviourSpec,
  series: readonly SpecSeries[],
  isMember: (symbol: string, time: number) => boolean = () => true,
): number[][] {
  assertBehaviourSpec(spec);
  const lookback = behaviourSpecLookback(spec);
  const regime = behaviourRegimeConditions(spec.regime);
  const panel = new Panel(series, intervalDurationMs(spec.candles), isMember);
  return series.map(({ symbol, candles }, s) =>
    candles.flatMap((candle, j) =>
      isMember(symbol, candle.openTime.getTime()) && signalsOf(spec, panel, s, j, lookback, regime) ? [j] : [],
    ),
  );
}

export interface SpecEvent {
  symbol: string;
  signalTime: number;
  entryTime: number;
  exitTime: number;
  gross: number;
  funding: number;
  net: number;
  liquidated: boolean;
}

export interface EventDay {
  /** UTC day of the signals, YYYY-MM-DD. */
  day: string;
  events: number;
  /** Mean net return of the day's events, at double costs, as 1x isolated positions. */
  x: number;
  /** The baseline: every candle of the universe that day, same side and horizon. */
  y: number;
  /** Relative return (1 + x) / max(1 + y, floor) - 1. */
  z: number;
  /** Arithmetic excess x - y. */
  d: number;
}

export interface MeasuredSpec {
  id: string;
  lookback: number;
  events: SpecEvent[];
  days: EventDay[];
}

export interface MeasureOptions {
  /** Point-in-time universe membership; every series is a member when omitted. */
  isMember?: (symbol: string, time: number) => boolean;
  /** Only signals inside this period. */
  period?: StudyPeriod;
}

/**
 * Events of the spec: entry at the next open, exit at the open `horizon` candles later, measured
 * with the spec's measurement block. After an event, the coin's next may start only once it has
 * ended. Each UTC day's events are averaged and set against the baseline of the same day.
 */
export function measureBehaviourSpec(spec: BehaviourSpec, series: readonly SpecSeries[], options: MeasureOptions = {}): MeasuredSpec {
  assertBehaviourSpec(spec);
  const isMember = options.isMember ?? (() => true);
  const chosen = "asset" in spec.scope ? series.filter(({ symbol }) => symbol === (spec.scope as { asset: string }).asset) : series;
  if (!chosen.length) throw new Error("No series in the spec's scope");
  const durationMs = intervalDurationMs(spec.candles);
  const lookback = behaviourSpecLookback(spec);
  const side: 1 | -1 = spec.side === "long" ? 1 : -1;
  const start = options.period ? Date.parse(`${options.period.start}T00:00:00Z`) : -Infinity;
  const end = options.period ? Date.parse(`${options.period.end}T00:00:00Z`) : Infinity;
  const signals = behaviourSpecSignals(spec, chosen, isMember);

  const measureAt = (s: number, i: number): Omit<SpecEvent, "symbol"> | undefined => {
    const { candles, funding } = chosen[s];
    const exitIndex = i + 1 + spec.horizon;
    if (exitIndex >= candles.length) return undefined;
    // A gap inside the holding period would hide prices: no event.
    if (candles[exitIndex].openTime.getTime() - candles[i].openTime.getTime() !== (spec.horizon + 1) * durationMs) return undefined;
    const entryTime = candles[i + 1].openTime.getTime();
    const exitTime = candles[exitIndex].openTime.getTime();
    let fundingSum = 0;
    for (const [time, rate] of funding ?? []) if (time >= entryTime && time < exitTime) fundingSum += rate;
    const measured = measureIsolated(candles.slice(i + 1, exitIndex), candles[exitIndex].open, side, fundingSum, spec.market, spec.measurement);
    return { signalTime: candles[i].openTime.getTime(), entryTime, exitTime, ...measured };
  };

  const events: SpecEvent[] = [];
  chosen.forEach(({ symbol }, s) => {
    let freeFrom = -1;
    for (const i of signals[s]) {
      if (i < freeFrom) continue;
      const event = measureAt(s, i);
      if (!event || event.signalTime < start || event.signalTime >= end) continue;
      events.push({ symbol, ...event });
      freeFrom = i + 1 + spec.horizon;
    }
  });
  events.sort((a, b) => a.signalTime - b.signalTime || a.symbol.localeCompare(b.symbol));

  // The baseline: the same position from every member candle of the universe, every day.
  const baseline = new Map<number, { sum: number; count: number }>();
  const eventDays = new Set(events.map(({ signalTime }) => Math.floor(signalTime / DAY_MS)));
  chosen.forEach(({ symbol, candles }, s) => {
    for (let i = lookback - 1; i < candles.length; i++) {
      const time = candles[i].openTime.getTime();
      const day = Math.floor(time / DAY_MS);
      if (!eventDays.has(day) || !isMember(symbol, time)) continue;
      const measured = measureAt(s, i);
      if (!measured) continue;
      const entry = baseline.get(day) ?? { sum: 0, count: 0 };
      entry.sum += measured.net;
      entry.count++;
      baseline.set(day, entry);
    }
  });

  const byDay = new Map<number, number[]>();
  for (const event of events) {
    const day = Math.floor(event.signalTime / DAY_MS);
    (byDay.get(day) ?? byDay.set(day, []).get(day)!).push(event.net);
  }
  const floor = spec.measurement.denominatorFloor;
  const days = [...byDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, nets]): EventDay => {
      const x = nets.reduce((a, b) => a + b, 0) / nets.length;
      const base = baseline.get(day)!;
      const y = base.sum / base.count;
      return {
        day: new Date(day * DAY_MS).toISOString().slice(0, 10),
        events: nets.length,
        x,
        y,
        z: (1 + x) / Math.max(1 + y, floor) - 1,
        d: x - y,
      };
    });
  return { id: behaviourSpecId(spec), lookback, events, days };
}
