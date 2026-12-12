/**
 * What: `pnpm research:lina-c0` writes Lina's starting records: the historical trial count N
 * and the H1 check, to apps/worker/research-results/lina-c0/.
 * Why: Revision 5, section 14. Both come from committed sources only, so anyone can run it
 * again and get the same files. The office backtest count was read once from backtest_runs.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LINA_RULES_V1 } from "@trafind/trading-core";
import { CANDIDATES } from "./candidates.js";
import { DATA_LEDGER } from "./data-ledger.js";
import {
  holdoutOverlaps,
  reconstructTrials,
  type DataRead,
  type StudyRecord,
  type UnregisteredTrials,
} from "./lina-reconstruction.js";
import { RESULTS_ROOT } from "./paths.js";

const RETROSPECTIVE =
  "Registered after the run, when the register was made (commit dcb8aa9, 2026-12-11): it cannot show that nothing else was tried.";

/** Studies 1 to 11 were listed afterwards; later ones were registered in their rules commit. */
export const STUDY_RECORDS: readonly StudyRecord[] = [
  ...["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"].map(
    (study): StudyRecord => ({ study, state: "INCOMPLETE", reason: RETROSPECTIVE }),
  ),
  { study: "12", state: "COMPLETE", reason: "Registered in its rules commit 8078b29, before the run." },
  { study: "FT1", state: "COMPLETE", reason: "Both ideas fixed in docs/strategy-research.md (rules 2026-12-11) before its start on 2026-12-14." },
  { study: "d-b1", state: "COMPLETE", reason: "Registered by committing batch b1 (e150613) before the run." },
];

/** Backtests run from the office, outside any study: 7 rows in backtest_runs on 2026-12-12. */
export const OFFICE_BACKTESTS: readonly UnregisteredTrials[] = [
  {
    source: "backtest_runs, read 2026-12-12",
    trials: 7,
    note: "EMA Trend Pullback, Spot 1h, 6 runs from 2026-11-22; EMA Trend Pullback Long/Short, Futures 4h, 1 run on 2026-12-11. All data from 2025-12-08 on.",
  },
];

/**
 * Candles read before a study's period to warm its indicators up. The data ledger lists only
 * the periods themselves, so these come from the study code.
 */
export const WARM_UP_READS: readonly DataRead[] = [
  {
    study: "6",
    market: "SPOT",
    start: "2020-09-15",
    end: "2021-01-01",
    use: "WARM_UP",
    source: "apps/worker/src/backtesting/five-strategies-study.ts: RANGE starts 2020-09-15 (BTC, ETH, SOL, XRP, BNB; 15m, 1h, 4h)",
  },
  {
    study: "7",
    market: "SPOT",
    start: "2020-11-02",
    end: "2021-01-01",
    use: "WARM_UP",
    source: "apps/worker/src/backtesting/weekly-momentum-study.ts: HISTORY_DAYS = 60 before block 2021-01-01 (daily candles)",
  },
  {
    study: "3",
    market: "USD_M_FUTURES",
    start: "2020-09-15",
    end: "2021-01-01",
    use: "WARM_UP",
    source: "apps/worker/src/backtesting/old-history-study.ts: DOWNLOAD starts 2020-09-15",
  },
];

/** Every market-data read of a study: its periods (data ledger) and its warm-up candles. */
export function studyDataReads(): DataRead[] {
  return [
    ...DATA_LEDGER.map((entry): DataRead => ({
      study: entry.study,
      market: entry.market,
      start: entry.period.start,
      end: entry.period.end,
      use: entry.use,
      source: "apps/worker/src/research/data-ledger.ts",
    })),
    ...WARM_UP_READS,
  ];
}

export function buildLinaC0Report() {
  const trials = reconstructTrials(CANDIDATES, STUDY_RECORDS, OFFICE_BACKTESTS);
  const reads = studyDataReads();
  const h1 = LINA_RULES_V1.holdouts.find((holdout) => holdout.id === "H1")!;
  const overlaps = holdoutOverlaps(reads, "SPOT", h1.start, h1.end!);
  return {
    rulesVersion: LINA_RULES_V1.version,
    trials,
    h1: {
      holdout: { start: h1.start, end: h1.end },
      clean: overlaps.length === 0,
      overlaps,
      untouchedUntil: overlaps.length ? overlaps.map((overlap) => overlap.start).sort()[0] : null,
    },
  };
}

function markdown(report: ReturnType<typeof buildLinaC0Report>): string {
  const { trials, h1 } = report;
  return [
    "# Lina C0: historical trials and the H1 check",
    "",
    "Written by `pnpm research:lina-c0` from committed sources. Do not edit by hand.",
    "",
    "## Trials so far",
    "",
    "| Study | Record | Listed | Counted | Why |",
    "| --- | --- | ---: | ---: | --- |",
    ...trials.rows.map((row) => `| ${row.study} | ${row.state} | ${row.listed} | ${row.counted} | ${row.reason} |`),
    ...trials.unregistered.map((item) => `| office | COMPLETE | ${item.trials} | ${item.trials} | ${item.source}: ${item.note} |`),
    "",
    `Listed trials: **${trials.listed}**. Counted N for DSR*: **${trials.counted}**. DSR* is also reported at ${trials.sensitivity.join(", ")}.`,
    "",
    `## H1 (Spot, ${h1.holdout.start} to ${h1.holdout.end})`,
    "",
    h1.clean
      ? "No study listed here read Spot data inside H1, warm-up candles included."
      : [
          "H1 is **not clean**. These reads fall inside it:",
          "",
          "| Study | Use | From | To (exclusive) | Source |",
          "| --- | --- | --- | --- | --- |",
          ...h1.overlaps.map((overlap) => `| ${overlap.study} | ${overlap.use} | ${overlap.start} | ${overlap.end} | ${overlap.source} |`),
          "",
          `Spot data before ${h1.untouchedUntil} has not been read by any study. The user decides whether H1 ends the day before that.`,
        ].join("\n"),
    "",
  ].join("\n");
}

if (process.argv[1]?.endsWith("lina-c0-report.ts")) {
  const report = buildLinaC0Report();
  const folder = join(RESULTS_ROOT, "lina-c0");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "reconstruction.json"), `${JSON.stringify(report, null, 1)}\n`);
  writeFileSync(join(folder, "reconstruction.md"), markdown(report));
  console.log(`N = ${report.trials.counted}; H1 ${report.h1.clean ? "clean" : `touched from ${report.h1.untouchedUntil}`}`);
}
