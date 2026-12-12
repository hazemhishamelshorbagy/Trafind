/**
 * What: `pnpm research:lina-calibration` runs Lina's calibration (Revision 5, section 6.9) and
 * writes apps/worker/research-results/<LINA_CALIBRATION_RUN, default lina-c2>/: every generator and market, the pass rules,
 * and power by effect size.
 *   job <tune|final> <generator> <market> [plantedSharpe]   one part, into the cache
 *   level                                                   the per-batch screen level (B7)
 *   merge                                                   the committed summary and report
 *   all                                                     tuning, level, final parts, merge
 * Tuning and final runs use different seeds: the level is chosen on one and judged on the other.
 * Why: The smoke batch (C4) needs this calibration committed first. Generator 1 resamples real
 * daily Futures returns from 2021-01-01 to 2026-11-30 only (inside discovery, never a holdout),
 * from the measurement 1 cache; signals are random, so no behaviour is read.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  judgeCalibration,
  LINA_RULES,
  proportion,
  runCalibration,
  type CalibrationGenerator,
  type CalibrationSummary,
  type LinaMarket,
  type Proportion,
} from "@trafind/trading-core";
import { realRows } from "./lina-real-returns.js";
import { CACHE_ROOT, RESULTS_ROOT } from "./paths.js";

// Each phase keeps its own committed results; C1b's stay in lina-c1b.
const RUN = process.env.LINA_CALIBRATION_RUN ?? "lina-c2";
const OUT = join(RESULTS_ROOT, RUN);
const PARTS = join(CACHE_ROOT, RUN);
type Phase = "tune" | "final";
// Each final run of a new rules version takes seeds no earlier run used (v2: 20,261,212; v3: 31,000,000).
const FIRST_SEED: Record<Phase, number> = { tune: 7_000_000, final: 31_000_000 };
/** Per-batch levels tried for B7, largest first; S / K = 0.025 is v1's. */
export const BATCH_LEVELS = [0.025, 0.02, 0.015, 0.0125, 0.01, 0.0075, 0.005, 0.0025];
const DAILY = join(CACHE_ROOT, "measure-1", "days");
const CAMPAIGNS = 1_000;
const POWER_CAMPAIGNS = 200;
const PLANTED = [0.1, 0.2, 0.3, 0.4];
const GENERATORS: CalibrationGenerator[] = ["real-blocks", "factor-garch", "adversarial"];
const MARKETS: LinaMarket[] = ["SPOT", "FUTURES"];

function partName(generator: string, market: string, sharpe?: number) {
  return `${generator}-${market}${sharpe === undefined ? "" : `-s${sharpe}`}.json`;
}

function runJob(phase: Phase, generator: CalibrationGenerator, market: LinaMarket, sharpe?: number) {
  mkdirSync(join(PARTS, phase), { recursive: true });
  const started = Date.now();
  const real = generator === "real-blocks" ? realRows() : undefined;
  const summary = runCalibration({
    generator,
    market,
    campaigns: generator === "planted" ? POWER_CAMPAIGNS : CAMPAIGNS,
    firstSeed: FIRST_SEED[phase] + (market === "SPOT" ? 0 : 500_000) + GENERATORS.indexOf(generator) * 100_000,
    realRows: real?.rows,
    plantedSharpe: sharpe,
  });
  const part = { summary, seconds: (Date.now() - started) / 1000, realData: real && { hash: real.hash, days: real.rows.length, filesRead: real.coins } };
  writeFileSync(join(PARTS, phase, partName(generator, market, sharpe)), JSON.stringify(part, null, 2));
  console.log(`${phase} ${generator} ${market}${sharpe === undefined ? "" : ` s=${sharpe}`}: ${part.seconds.toFixed(0)} s`);
}

const percent = (value: Proportion) => `${(100 * value.share).toFixed(1)}% (${value.count}/${value.of}; 95% CI ${(100 * value.low).toFixed(1)}–${(100 * value.high).toFixed(1)}%)`;

function readParts(phase: Phase) {
  return readdirSync(join(PARTS, phase))
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(PARTS, phase, name), "utf8")) as { summary: CalibrationSummary; realData?: { hash: string; days: number } });
}

/** Null passage at each level on the tuning run, and the largest level whose upper bound passes everywhere. */
function chooseLevel() {
  const summaries = readParts("tune").map(({ summary }) => summary);
  const table = BATCH_LEVELS.map((level) => ({
    level,
    passage: summaries.map((summary) => ({
      generator: summary.generator,
      market: summary.market,
      ...proportion(summary.nullLeadLevels.filter((value) => value <= level).length, summary.nullLeadLevels.length),
    })),
  }));
  const chosen = table.find(({ passage }) => passage.every(({ high }) => high <= LINA_RULES.screen.nullPassageUpperBound))?.level;
  return { table, chosen };
}

function merge() {
  const parts = readParts("final");
  // Intervals are recomputed from the stored counts, so a fix to them needs no new run.
  const summaries = parts.map(({ summary }) =>
    Object.fromEntries(
      Object.entries(summary).map(([key, value]) => [
        key,
        value && typeof value === "object" && "count" in value ? proportion(value.count, value.of) : value,
      ]),
    ) as unknown as CalibrationSummary,
  );
  const verdicts = judgeCalibration(summaries);
  const tuning = chooseLevel();
  if (LINA_RULES.screen.batchLevel !== tuning.chosen) {
    verdicts.push({ check: "Batch level in the rules", pass: false, detail: `rules ${LINA_RULES.screen.batchLevel}, tuning chose ${tuning.chosen}` });
  }
  const realData = parts.find(({ realData }) => realData)?.realData;
  mkdirSync(OUT, { recursive: true });
  const stored = summaries.map(({ nullLeadLevels: _levels, ...rest }) => rest);
  writeFileSync(join(OUT, "calibration.json"), `${JSON.stringify({ rules: LINA_RULES.version, realData, tuning, verdicts, summaries: stored }, null, 2)}\n`);
  const lines = [
    `# Lina calibration (${RUN}), ${LINA_RULES.version} (Revision 5, section 6.9)`,
    "",
    "Generated by `pnpm research:lina-calibration`. Seeded; never tuned on real results. The per-batch",
    "screen level was chosen on the tuning run's seeds and is judged here on different seeds.",
    "",
    `Real data: daily Futures returns of each day's 20 most traded coins, 2021-01-01 to 2026-11-30, ${realData?.days ?? "?"} days, sha256 ${realData?.hash ?? "?"}.`,
    "",
    "## Pass rules",
    "",
    "| Check | Result | Pass |",
    "| --- | --- | --- |",
    ...verdicts.map(({ check, detail, pass }) => `| ${check} | ${detail} | ${pass ? "yes" : "**no**"} |`),
    "",
    "## Per-batch screen level (B7, tuning run)",
    "",
    "Share of null campaigns with any lead at each level; the rule is an upper bound of at most 25% everywhere.",
    "",
    `| Level | ${tuning.table[0].passage.map(({ generator, market }) => `${generator} ${market}`).join(" | ")} |`,
    `| --- |${tuning.table[0].passage.map(() => " --- |").join("")}`,
    ...tuning.table.map(({ level, passage }) => `| ${level}${level === tuning.chosen ? " (chosen)" : ""} | ${passage.map(percent).join(" | ")} |`),
    "",
    "## Every generator",
    "",
    "| Generator | Market | Campaigns | Any null lead | Leg 1 false confirmation | Both legs false confirmation | Adversarial confirmed after the screen | Bootstrap KS p (reported) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...summaries
      .filter(({ generator }) => generator !== "planted")
      .map((s) => `| ${s.generator} | ${s.market} | ${s.campaigns} | ${percent(s.anyLead)} | ${percent(s.leg1FalseConfirmation)} | ${percent(s.bothFalseConfirmation)} | ${s.adversarialConfirmed ? percent(s.adversarialConfirmed) : "–"} | ${s.bootstrapUniformity ? s.bootstrapUniformity.p.toFixed(4) : "–"} |`),
    "",
    "## Adversarial members tested directly",
    "",
    "Batch 1's adversarial trials (an edge that flips with a persistent regime and averages zero: a true H0', a",
    "false H0) entered every round whatever the screen said. Leg 1 may confirm them; both legs should rarely.",
    "",
    "| Market | Leg 1 alone confirmed one | Both legs confirmed one |",
    "| --- | --- | --- |",
    ...summaries
      .filter(({ adversarialForcedLeg1 }) => adversarialForcedLeg1)
      .map((s) => `| ${s.market} | ${percent(s.adversarialForcedLeg1!)} | ${percent(s.adversarialForcedBoth!)} |`),
    "",
    "## Power (planted effects)",
    "",
    "Two planted trials per batch; daily Sharpe of their excess d as given.",
    "",
    "| Market | Daily Sharpe | Planted trials that became leads | Planted trials confirmed |",
    "| --- | --- | --- | --- |",
    ...summaries
      .filter(({ generator }) => generator === "planted")
      .sort((a, b) => a.market.localeCompare(b.market) || (a.plantedSharpe ?? 0) - (b.plantedSharpe ?? 0))
      .map((s) => `| ${s.market} | ${s.plantedSharpe} | ${percent(s.plantedLead!)} | ${percent(s.plantedConfirmed!)} |`),
    "",
  ];
  writeFileSync(join(OUT, "calibration.md"), lines.join("\n"));
  console.log(lines.join("\n"));
}

const [command, ...args] = process.argv.slice(2);
if (command === "job") {
  const [phase, generator, market, sharpe] = args;
  runJob(phase as Phase, generator as CalibrationGenerator, market as LinaMarket, sharpe === undefined ? undefined : Number(sharpe));
} else if (command === "level") {
  const { table, chosen } = chooseLevel();
  for (const { level, passage } of table) console.log(level, passage.map(({ generator, market, share, high }) => `${generator} ${market} ${(100 * share).toFixed(1)}% (≤${(100 * high).toFixed(1)}%)`).join(" | "));
  console.log("chosen", chosen, "rules", LINA_RULES.screen.batchLevel);
} else if (command === "merge") {
  merge();
} else if (command === "all") {
  if (!existsSync(DAILY)) throw new Error(`Generator 1 needs the measurement 1 cache at ${DAILY}`);
  for (const one of MARKETS) for (const kind of ["real-blocks", "factor-garch"] as const) runJob("tune", kind, one);
  const { chosen } = chooseLevel();
  if (chosen !== LINA_RULES.screen.batchLevel) {
    throw new Error(`Tuning chose ${chosen}; set the batchLevel of a new rules version to it and commit before the final run`);
  }
  for (const one of MARKETS) {
    for (const kind of GENERATORS) runJob("final", kind, one);
    for (const value of PLANTED) runJob("final", "planted", one, value);
  }
  merge();
} else {
  console.log("Usage: lina-calibration.ts job <tune|final> <generator> <market> [plantedSharpe] | level | merge | all");
}
