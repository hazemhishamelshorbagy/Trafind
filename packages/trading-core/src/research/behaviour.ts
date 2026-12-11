/**
 * What: Measures a market behaviour as events: a detector sees only the candles up to its own,
 * and each event is measured from the next candle's open over a fixed number of candles, with
 * costs, funding, and the worst and best moves on the way (MAE and MFE).
 * Why: Before any strategy, a behaviour is measured the same way for every family, with no
 * lookahead: the detector never receives a later candle.
 */
import type { Candle } from "../backtesting/backtest.types.js";
import type { StudyPeriod } from "./study-spec.js";
import { summarizeSample, type SampleSummary } from "./statistics.js";

export type EventSide = 1 | -1;

export interface Behaviour {
  name: string;
  /** Candles the detector receives, ending with the signal candle. */
  lookback: number;
  /** Candles held: entry at the next open, exit at the open `horizon` candles later. */
  horizon: number;
  /** 1 to buy, -1 to sell, 0 for no event. Sees only `lookback` candles up to the signal. */
  detect(history: readonly Candle[]): EventSide | 0;
}

export interface BehaviourSeries {
  symbol: string;
  /** Consecutive candles of one interval, oldest first. */
  candles: readonly Candle[];
  /** Funding events [time ms, rate], oldest first; omit for Spot. */
  funding?: readonly (readonly [number, number])[];
}

export interface BehaviourEvent {
  symbol: string;
  signalTime: number;
  entryTime: number;
  exitTime: number;
  side: EventSide;
  /** Return of the position before costs and funding. */
  gross: number;
  /** Funding paid (positive) or received (negative) while held, as a share of the position. */
  funding: number;
  /** Worst move against the position on the way, at most 0. */
  mae: number;
  /** Best move for the position on the way, at least 0. */
  mfe: number;
}

export interface RoundTripCosts {
  normal: number;
  double: number;
}

function fundingBetween(rows: readonly (readonly [number, number])[] | undefined, from: number, to: number): number {
  if (!rows) return 0;
  let sum = 0;
  for (const [time, rate] of rows) if (time >= from && time < to) sum += rate;
  return sum;
}

/** Events of one behaviour; after an event, the next may start only once it has ended. */
export function measureBehaviour(behaviour: Behaviour, series: readonly BehaviourSeries[]): BehaviourEvent[] {
  if (!Number.isInteger(behaviour.lookback) || behaviour.lookback < 1 || !Number.isInteger(behaviour.horizon) || behaviour.horizon < 1) {
    throw new Error("lookback and horizon must be positive integers");
  }
  const events: BehaviourEvent[] = [];
  for (const { symbol, candles, funding } of series) {
    for (let i = behaviour.lookback - 1; i + 1 + behaviour.horizon < candles.length; i++) {
      const side = behaviour.detect(candles.slice(i + 1 - behaviour.lookback, i + 1));
      if (side === 0) continue;
      const entry = candles[i + 1];
      const exit = candles[i + 1 + behaviour.horizon];
      let mae = 0;
      let mfe = 0;
      for (let k = i + 1; k < i + 1 + behaviour.horizon; k++) {
        const low = candles[k].low / entry.open - 1;
        const high = candles[k].high / entry.open - 1;
        mae = Math.min(mae, side > 0 ? low : -high);
        mfe = Math.max(mfe, side > 0 ? high : -low);
      }
      events.push({
        symbol,
        signalTime: candles[i].openTime.getTime(),
        entryTime: entry.openTime.getTime(),
        exitTime: exit.openTime.getTime(),
        side,
        gross: side * (exit.open / entry.open - 1),
        funding: side * fundingBetween(funding, entry.openTime.getTime(), exit.openTime.getTime()),
        mae,
        mfe,
      });
      i += behaviour.horizon;
    }
  }
  return events.sort((a, b) => a.signalTime - b.signalTime || a.symbol.localeCompare(b.symbol));
}

export interface BehaviourPeriodReport {
  events: number;
  /** Independent days: events of one UTC day are averaged first. */
  days: number;
  gross: SampleSummary;
  netNormal: SampleSummary;
  netDouble: SampleSummary;
  medianMae: number;
  medianMfe: number;
  /** Mean gross return per symbol. */
  bySymbol: Record<string, number>;
  /** Mean net return at double costs per calendar year. */
  byYear: Record<string, number>;
  /** Net return at double costs of each independent day, oldest first. */
  dailyNetDouble: number[];
}

const DAY = 86_400_000;
const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/** Events of a period, judged per independent day. */
export function summarizeBehaviour(events: readonly BehaviourEvent[], costs: RoundTripCosts, period: StudyPeriod): BehaviourPeriodReport {
  const start = Date.parse(`${period.start}T00:00:00Z`);
  const end = Date.parse(`${period.end}T00:00:00Z`);
  const inside = events.filter(({ signalTime }) => signalTime >= start && signalTime < end);
  const byDay = (value: (event: BehaviourEvent) => number) => {
    const days = new Map<number, number[]>();
    for (const event of [...inside].sort((a, b) => a.signalTime - b.signalTime)) {
      const day = Math.floor(event.signalTime / DAY);
      (days.get(day) ?? days.set(day, []).get(day)!).push(value(event));
    }
    return [...days.values()].map((list) => list.reduce((a, b) => a + b, 0) / list.length);
  };
  const net = (cost: number) => (event: BehaviourEvent) => event.gross - event.funding - cost;
  const group = (key: (event: BehaviourEvent) => string, value: (event: BehaviourEvent) => number) => {
    const groups: Record<string, number[]> = {};
    for (const event of inside) (groups[key(event)] ??= []).push(value(event));
    return Object.fromEntries(Object.entries(groups).map(([name, list]) => [name, list.reduce((a, b) => a + b, 0) / list.length]));
  };
  const gross = byDay(({ gross }) => gross);
  const dailyNetDouble = byDay(net(costs.double));
  return {
    events: inside.length,
    days: gross.length,
    gross: summarizeSample(gross),
    netNormal: summarizeSample(byDay(net(costs.normal))),
    netDouble: summarizeSample(dailyNetDouble),
    medianMae: median(inside.map(({ mae }) => mae)),
    medianMfe: median(inside.map(({ mfe }) => mfe)),
    bySymbol: group(({ symbol }) => symbol, ({ gross }) => gross),
    byYear: group(({ signalTime }) => String(new Date(signalTime).getUTCFullYear()), net(costs.double)),
    dailyNetDouble,
  };
}
