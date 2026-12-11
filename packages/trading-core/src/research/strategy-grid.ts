/**
 * What: The first hypothesis generator of the discovery engine: named templates that turn a
 * few parameters into a StrategySpec, and the expansion of a template over a grid of values,
 * with each point's neighbours (the points one step away on one axis).
 * Why: Discovery engine stage B. Ideas come out as data (StrategySpec), never as code, from a
 * fixed recipe anyone can re-run. Neighbours let the pass rules ask whether a result is a
 * plateau or a lucky point. Pure: hashing, files and registration live in the worker.
 */
import type { ResearchMarket, StrategyFamily } from "./study-spec.js";
import { validateStrategySpec, type StopRule, type StrategySpec } from "./strategy-spec.js";

export type GridValues = Record<string, number>;

export interface StrategyTemplate {
  name: string;
  family: StrategyFamily;
  /** In words, for people: what the template's strategies bet on. */
  idea: string;
  /** Parameters the template needs; a grid gives each a list of values. */
  parameters: readonly string[];
  build(values: GridValues, market: ResearchMarket): StrategySpec;
}

const stopOf = (values: GridValues): StopRule =>
  values.atrMultiple !== undefined ? { atr: { period: 14, multiple: values.atrMultiple } } : { percent: values.stopPercent };

const withShort = (market: ResearchMarket, short: StrategySpec["short"]) => (market === "USD_M_FUTURES" ? { short } : {});

export const STRATEGY_TEMPLATES: readonly StrategyTemplate[] = [
  {
    name: "own-trend-weekly",
    family: "MOMENTUM",
    idea: "A coin that rose over the last `days` days keeps rising the next week; one that fell keeps falling (Futures).",
    parameters: ["days", "stopPercent"],
    build: (values, market) => ({
      version: 1,
      candles: "1d",
      decideEvery: "week",
      lookback: values.days + 1,
      long: { left: { f: "return", candles: values.days }, op: ">", right: 0 },
      ...withShort(market, { left: { f: "return", candles: values.days }, op: "<", right: 0 }),
      stop: stopOf(values),
    }),
  },
  {
    name: "ema-trend-4h",
    family: "TREND",
    idea: "Hold the side of a fast EMA against a slow one on 4h candles.",
    parameters: ["fast", "slow", "atrMultiple"],
    build: (values, market) => ({
      version: 1,
      candles: "4h",
      decideEvery: "candle",
      lookback: values.slow * 2,
      long: { left: { f: "ema", period: values.fast }, op: ">", right: { f: "ema", period: values.slow } },
      ...withShort(market, { left: { f: "ema", period: values.fast }, op: "<", right: { f: "ema", period: values.slow } }),
      stop: stopOf(values),
    }),
  },
  {
    name: "rsi-reversion-4h",
    family: "MEAN_REVERSION",
    idea: "Buy when the 14-candle RSI on 4h candles is below `low`; short when above 100 minus `low` (Futures).",
    parameters: ["low", "atrMultiple"],
    build: (values, market) => ({
      version: 1,
      candles: "4h",
      decideEvery: "candle",
      lookback: 60,
      long: { left: { f: "rsi", period: 14 }, op: "<", right: values.low },
      ...withShort(market, { left: { f: "rsi", period: 14 }, op: ">", right: 100 - values.low }),
      stop: stopOf(values),
    }),
  },
];

export function findTemplate(name: string): StrategyTemplate {
  const template = STRATEGY_TEMPLATES.find((one) => one.name === name);
  if (!template) throw new Error(`No strategy template "${name}". Known: ${STRATEGY_TEMPLATES.map((one) => one.name).join(", ")}`);
  return template;
}

export interface GridPoint {
  /** e.g. "ema-trend-4h fast=10 slow=40 atrMultiple=2" */
  label: string;
  values: GridValues;
  spec: StrategySpec;
  /** Labels of the valid points one step away on one axis. */
  neighbours: string[];
}

export interface GridExpansion {
  points: GridPoint[];
  /** Points whose spec failed validation: kept, never run. */
  refused: { label: string; values: GridValues; problems: string[] }[];
}

/**
 * Every combination of the grid's values, in a fixed order. Each axis lists distinct values in
 * increasing order. Points refused by validateStrategySpec are returned apart, with the reasons.
 */
export function expandGrid(template: StrategyTemplate, axes: Record<string, readonly number[]>, market: ResearchMarket): GridExpansion {
  const names = Object.keys(axes);
  const expected = [...template.parameters].sort().join(",");
  if ([...names].sort().join(",") !== expected) {
    throw new Error(`Template "${template.name}" takes exactly: ${expected}`);
  }
  for (const name of names) {
    const values = axes[name];
    if (!values.length || values.some((value, i) => !Number.isFinite(value) || (i > 0 && !(value > values[i - 1])))) {
      throw new Error(`Axis "${name}" needs distinct finite values in increasing order`);
    }
  }
  const order = template.parameters;
  const labelOf = (values: GridValues) => `${template.name} ${order.map((name) => `${name}=${values[name]}`).join(" ")}`;
  const combos: number[][] = order.reduce<number[][]>(
    (all, name) => all.flatMap((prefix) => axes[name].map((_, index) => [...prefix, index])),
    [[]],
  );
  const valuesOf = (indexes: number[]) => Object.fromEntries(order.map((name, i) => [name, axes[name][indexes[i]]])) as GridValues;
  const points: GridPoint[] = [];
  const refused: GridExpansion["refused"] = [];
  const valid = new Set<string>();
  for (const indexes of combos) {
    const values = valuesOf(indexes);
    const spec = template.build(values, market);
    const problems = validateStrategySpec(spec, market);
    if (problems.length) refused.push({ label: labelOf(values), values, problems });
    else {
      valid.add(indexes.join(","));
      points.push({ label: labelOf(values), values, spec, neighbours: [] });
    }
  }
  for (const indexes of combos.filter((one) => valid.has(one.join(",")))) {
    const point = points.find(({ label }) => label === labelOf(valuesOf(indexes)))!;
    for (let axis = 0; axis < order.length; axis++) {
      for (const step of [-1, 1]) {
        const next = indexes.map((index, i) => (i === axis ? index + step : index));
        if (next[axis] >= 0 && next[axis] < axes[order[axis]].length && valid.has(next.join(","))) {
          point.neighbours.push(labelOf(valuesOf(next)));
        }
      }
    }
  }
  return { points, refused };
}
