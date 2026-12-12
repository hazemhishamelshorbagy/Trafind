/**
 * What: `pnpm research:lina-calibration` runs Lina's calibration (Revision 5, section 6.9) and
 * writes apps/worker/research-results/lina-c1b/: every generator and market, the pass rules,
 * and power by effect size.
 *   job <generator> <market> [plantedSharpe]   one part, into the cache
 *   merge                                      the committed summary and report
 *   all                                        every part in turn, then merge
 * Why: The smoke batch (C4) needs this calibration committed first. Generator 1 resamples real
 * daily Futures returns from 2021-01-01 to 2026-11-30 only (inside discovery, never a holdout),
 * from the measurement 1 cache; signals are random, so no behaviour is read.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  judgeCalibration,
  proportion,
  runCalibration,
  type CalibrationGenerator,
  type CalibrationSummary,
  type LinaMarket,
  type Proportion,
} from "@trafind/trading-core";
import { CACHE_ROOT, RESULTS_ROOT } from "./paths.js";

const DAY_MS = 86_400_000;
const OUT = join(RESULTS_ROOT, "lina-c1b");
const PARTS = join(CACHE_ROOT, "lina-c1b");
const DAILY = join(CACHE_ROOT, "measure-1", "days");
const FIRST = Date.parse("2021-01-01T00:00:00Z");
const LAST = Date.parse("2026-11-30T00:00:00Z");
const CAMPAIGNS = 1_000;
const POWER_CAMPAIGNS = 200;
const PLANTED = [0.1, 0.2, 0.3, 0.4];
const GENERATORS: CalibrationGenerator[] = ["real-blocks", "factor-garch", "adversarial"];
const MARKETS: LinaMarket[] = ["SPOT", "FUTURES"];

/** Each day's 20 coins with the most USDT volume over the 30 days before it, and their returns. */
function realRows(): { rows: number[][]; hash: string; coins: number } {
  const files = readdirSync(DAILY).filter((name) => name.endsWith(".json"));
  const series = files.map((file) => {
    const { days } = JSON.parse(readFileSync(join(DAILY, file), "utf8")) as { days: [number, number, number][] };
    return new Map(days.map(([time, close, volume]) => [time, { close, volume }]));
  });
  const rows: number[][] = [];
  for (let day = FIRST; day <= LAST; day += DAY_MS) {
    const ranked: [number, number][] = [];
    for (const coin of series) {
      const today = coin.get(day);
      const before = coin.get(day - DAY_MS);
      if (!today || !before || !(before.close > 0)) continue;
      let volume = 0;
      let seen = 0;
      for (let back = 1; back <= 30; back++) {
        const earlier = coin.get(day - back * DAY_MS);
        if (earlier) {
          volume += earlier.volume;
          seen++;
        }
      }
      if (seen < 30) continue;
      ranked.push([volume, today.close / before.close - 1]);
    }
    ranked.sort((a, b) => b[0] - a[0]);
    rows.push(ranked.slice(0, 20).map(([, value]) => value));
  }
  const hash = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  return { rows, hash, coins: files.length };
}

function partName(generator: string, market: string, sharpe?: number) {
  return `${generator}-${market}${sharpe === undefined ? "" : `-s${sharpe}`}.json`;
}

function runJob(generator: CalibrationGenerator, market: LinaMarket, sharpe?: number) {
  mkdirSync(PARTS, { recursive: true });
  const started = Date.now();
  const real = generator === "real-blocks" ? realRows() : undefined;
  const summary = runCalibration({
    generator,
    market,
    campaigns: generator === "planted" ? POWER_CAMPAIGNS : CAMPAIGNS,
    firstSeed: 20261212 + (market === "SPOT" ? 0 : 500_000) + GENERATORS.indexOf(generator) * 100_000,
    realRows: real?.rows,
    plantedSharpe: sharpe,
  });
  const part = { summary, seconds: (Date.now() - started) / 1000, realData: real && { hash: real.hash, days: real.rows.length, filesRead: real.coins } };
  writeFileSync(join(PARTS, partName(generator, market, sharpe)), JSON.stringify(part, null, 2));
  console.log(`${generator} ${market}${sharpe === undefined ? "" : ` s=${sharpe}`}: ${part.seconds.toFixed(0)} s`);
}

const percent = (value: Proportion) => `${(100 * value.share).toFixed(1)}% (${value.count}/${value.of}; 95% CI ${(100 * value.low).toFixed(1)}–${(100 * value.high).toFixed(1)}%)`;

function merge() {
  const parts = readdirSync(PARTS)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(PARTS, name), "utf8")) as { summary: CalibrationSummary; realData?: { hash: string; days: number } });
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
  const realData = parts.find(({ realData }) => realData)?.realData;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "calibration.json"), `${JSON.stringify({ rules: "lina-rules-v1", realData, verdicts, summaries }, null, 2)}\n`);
  const lines = [
    "# Lina C1b calibration (Revision 5, section 6.9)",
    "",
    "Generated by `pnpm research:lina-calibration`. Seeded; never tuned on real results.",
    "",
    `Real data: daily Futures returns of each day's 20 most traded coins, 2021-01-01 to 2026-11-30, ${realData?.days ?? "?"} days, sha256 ${realData?.hash ?? "?"}.`,
    "",
    "## Pass rules",
    "",
    "| Check | Result | Pass |",
    "| --- | --- | --- |",
    ...verdicts.map(({ check, detail, pass }) => `| ${check} | ${detail} | ${pass ? "yes" : "**no**"} |`),
    "",
    "## Every generator",
    "",
    "| Generator | Market | Campaigns | Any null lead | Leg 1 false confirmation | Both legs false confirmation | Adversarial confirmed |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...summaries
      .filter(({ generator }) => generator !== "planted")
      .map((s) => `| ${s.generator} | ${s.market} | ${s.campaigns} | ${percent(s.anyLead)} | ${percent(s.leg1FalseConfirmation)} | ${percent(s.bothFalseConfirmation)} | ${s.adversarialConfirmed ? percent(s.adversarialConfirmed) : "–"} |`),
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

const [command, generator, market, sharpe] = process.argv.slice(2);
if (command === "job") {
  runJob(generator as CalibrationGenerator, market as LinaMarket, sharpe === undefined ? undefined : Number(sharpe));
} else if (command === "merge") {
  merge();
} else if (command === "all") {
  if (!existsSync(DAILY)) throw new Error(`Generator 1 needs the measurement 1 cache at ${DAILY}`);
  for (const one of MARKETS) {
    for (const kind of GENERATORS) runJob(kind, one);
    for (const value of PLANTED) runJob("planted", one, value);
  }
  merge();
} else {
  console.log("Usage: lina-calibration.ts job <generator> <market> [plantedSharpe] | merge | all");
}
