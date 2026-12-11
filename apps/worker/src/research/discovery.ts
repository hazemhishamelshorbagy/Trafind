/**
 * What: Quinn's Strategy Discovery: plans a batch of generated hypotheses from a grid, and
 * turns a committed batch into a study the shared pipeline runs (`pnpm study d-<batch>`).
 * Why: Discovery engine stage B. A generated idea goes through exactly what a hand-written one
 * does: registration before the run, the lock, the engine with costs and funding, the signal-only
 * run, Holm and the deflated Sharpe ratio over every candidate ever tried, and saved results.
 */
import {
  compileStrategy,
  expandGrid,
  findTemplate,
  validateStudySpec,
  type PassRules,
  type ResearchMarket,
  type StudyPeriod,
  type StudySpec,
} from "@trafind/trading-core";
import type { StrategyStudy } from "../backtesting/study-runner.js";
import { batchStudyId, hypothesisId, type StrategyBatch } from "./batch-files.js";
import { BATCHES_PATH } from "./paths.js";
import { blocksIn, FUTURES_UNIVERSE_NAME, loadFuturesBlocks, WARMUP_DAYS_AVAILABLE } from "./universe.js";

/** At most this many hypotheses a batch: every one raises the bar for all later ones. */
export const MAX_BATCH = 40;
/** The development period every Futures batch uses so far: study 8's eight blocks. */
export const DISCOVERY_PERIOD: StudyPeriod = { start: "2021-01-01", end: "2026-12-10" };

/** Study 12's pass rules; a batch is exploratory, so its best outcome is a lead. */
export const DISCOVERY_RULES: PassRules = {
  minNetDouble: 0,
  requireSignalOnlyProfit: true,
  minDeflatedSharpe: 0.95,
  maxHolmP: 0.05,
  maxNoProfitShare: 0.2,
  neighboursSameSign: true,
  profitWithoutBestFive: true,
};

export interface PlanBatchInput {
  id: string;
  template: string;
  axes: Record<string, number[]>;
  market: ResearchMarket;
  plannedOn: string;
  /** Batches already committed: their hypotheses are not registered twice. */
  existing: readonly StrategyBatch[];
  period?: StudyPeriod;
  warmupDays?: number;
  sampleMin?: number;
}

/** A new batch file's content. Throws when it would hold nothing to run or break a limit. */
export function planBatch(input: PlanBatchInput): StrategyBatch {
  const { id, market, existing } = input;
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error("A batch id may hold only a-z, 0-9 and -");
  if (existing.some((batch) => batch.id === id)) throw new Error(`Batch "${id}" exists already`);
  // Only Futures blocks are cached so far; Spot discovery needs its own point-in-time universe.
  if (market !== "USD_M_FUTURES") throw new Error("Discovery batches run on Futures only for now");
  const period = input.period ?? DISCOVERY_PERIOD;
  if (!blocksIn(period).length) throw new Error(`No block of the universe lies inside ${period.start} to ${period.end}`);
  const template = findTemplate(input.template);
  const { points, refused } = expandGrid(template, input.axes, market);
  const registered = new Map(existing.flatMap((batch) => batch.hypotheses.map(({ id: one }) => [one, batch.id] as const)));
  const ids = new Map(points.map((point) => [point.label, hypothesisId(market, point.spec)]));
  const duplicates = points.flatMap(({ label }) => {
    const batch = registered.get(ids.get(label)!);
    return batch ? [{ label, id: ids.get(label)!, batch }] : [];
  });
  const fresh = points.filter(({ label }) => !registered.has(ids.get(label)!));
  if (new Set(fresh.map(({ label }) => ids.get(label))).size !== fresh.length) throw new Error("Two grid points give the same strategy");
  if (!fresh.length) throw new Error("Every point of this grid is registered already");
  if (fresh.length > MAX_BATCH) throw new Error(`${fresh.length} hypotheses: a batch holds at most ${MAX_BATCH}`);
  const kept = new Set(fresh.map(({ label }) => label));
  const hypotheses = fresh.map((point) => ({
    id: ids.get(point.label)!,
    label: point.label,
    values: point.values,
    spec: point.spec,
    neighbours: point.neighbours.filter((label) => kept.has(label)).map((label) => ids.get(label)!),
  }));
  const alone = hypotheses.filter(({ neighbours }) => !neighbours.length);
  if (alone.length) throw new Error(`Without a neighbour in the batch: ${alone.map(({ label }) => label).join("; ")}. Give an axis two values or more.`);
  return {
    id,
    origin: "grid",
    generator: { template: template.name, axes: input.axes },
    plannedOn: input.plannedOn,
    market,
    family: template.family,
    idea: template.idea,
    universe: FUTURES_UNIVERSE_NAME,
    period,
    warmupDays: input.warmupDays ?? WARMUP_DAYS_AVAILABLE,
    sampleMin: input.sampleMin ?? 300,
    hypotheses,
    refused: refused.map(({ label, problems }) => ({ label, problems })),
    duplicates,
  };
}

export function batchSpec(batch: StrategyBatch): StudySpec {
  return {
    id: batchStudyId(batch),
    title: `Discovery batch ${batch.id}: ${batch.generator.template}, ${batch.hypotheses.length} hypotheses`,
    family: batch.family,
    kind: "EXPLORATORY",
    hypothesis: `${batch.idea} Each grid point is its own hypothesis: ${batch.generator.template} over ${JSON.stringify(batch.generator.axes)}.`,
    mechanism: "Generated from a template, not from an observed mechanism: a screen for leads, never a confirmation.",
    disproof:
      "No profit at double costs in the account or the signal-only run, a deflated Sharpe ratio below 0.95 over every " +
      "registered candidate, a Holm p above 0.05 within the batch, or a neighbour without profit.",
    market: batch.market,
    universe: batch.universe,
    data: ["1h Futures candles", "funding events"],
    periods: { development: batch.period },
    candidates: batch.hypotheses.map(({ id }) => id),
    neighbours: [],
    sampleMin: batch.sampleMin,
    rules: DISCOVERY_RULES,
  };
}

/** The study the pipeline runs for a committed batch; its spec file is the batch file. */
export function batchStudy(batch: StrategyBatch): StrategyStudy {
  const spec = batchSpec(batch);
  const problems = validateStudySpec(spec);
  if (problems.length) throw new Error(`Batch ${batch.id}: ${problems.join("; ")}`);
  const byId = new Map(batch.hypotheses.map((hypothesis) => [hypothesis.id, hypothesis]));
  return {
    type: "strategy",
    spec,
    specFile: `${BATCHES_PATH}/${batch.id}.json`,
    load: async (period) => loadFuturesBlocks(period, batch.warmupDays),
    strategies: Object.fromEntries(
      batch.hypotheses.map(({ id, label, spec: strategy }) => [id, () => compileStrategy(strategy, batch.market, label)]),
    ),
    neighboursOf: (id) => byId.get(id)?.neighbours ?? [],
  };
}
