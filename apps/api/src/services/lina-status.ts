/**
 * What: What Lina's room shows: her fixed rules, the committed C0 report (trial count and the
 * H1 check), and how many exposure records are stored.
 * Why: The office may only state stored facts. Each part comes from committed code, a
 * committed file or the database, and nothing here runs research or decides anything.
 */
import { readFile } from "node:fs/promises";
import { LINA_RULES } from "@trafind/trading-core";
import { loadLinaResearch, type LinaResearch } from "./lina-research.js";

/** Written by `pnpm research:lina-c0`; the same path from src and from dist. */
const RECONSTRUCTION = new URL("../../../worker/research-results/lina-c0/reconstruction.json", import.meta.url);

interface Reconstruction {
  trials: {
    rows: { study: string; state: string; listed: number; counted: number; reason: string }[];
    unregistered: { source: string; trials: number; note: string }[];
    listed: number;
    counted: number;
    sensitivity: number[];
  };
  h1: { holdout: { start: string; end: string }; clean: boolean; overlaps: unknown[] };
}

export interface ExposureCount {
  rows: number;
  latest: string | null;
}

export type ExposureCounter = () => Promise<Record<"miraSnapshots" | "sentMessages" | "apiReads", { rows: number; latest: Date | null }>>;

const countFromDatabase: ExposureCounter = async () => {
  const { countExposureRecords } = await import("@trafind/database");
  return countExposureRecords();
};

/** OVERDRAWN as the database ledger holds it; null when the ledger tables are missing. */
const overdrawnFromDatabase = async (campaign: string) => {
  const { readLinaLedger } = await import("@trafind/database");
  return (await readLinaLedger(campaign, `lina:${campaign}`)).ledger.overdrawn;
};

export async function loadLinaStatus(
  count: ExposureCounter = countFromDatabase,
  readReport: () => Promise<string> = () => readFile(RECONSTRUCTION, "utf8"),
  loadResearch: () => Promise<LinaResearch> = () => loadLinaResearch(undefined, overdrawnFromDatabase),
) {
  const report = JSON.parse(await readReport()) as Reconstruction;
  // The tables arrive with a migration the user applies; until then the room says so.
  const exposure = await count().then(
    (counts) =>
      Object.fromEntries(
        Object.entries(counts).map(([name, { rows, latest }]) => [name, { rows, latest: latest?.toISOString() ?? null }]),
      ) as Record<"miraSnapshots" | "sentMessages" | "apiReads", ExposureCount>,
    () => null,
  );
  const rules = LINA_RULES;
  const research = await loadResearch();
  return {
    rules: {
      version: rules.version,
      campaignAlpha: rules.alpha.campaign,
      rounds: rules.alpha.rounds,
      lifetimeAlphaPerMarket: rules.alpha.lifetimePerMarket,
      screenLevel: rules.screen.level,
      batches: rules.screen.batches,
      maxBatchSize: rules.screen.maxBatchSize,
      embargoDays: rules.confirmation.embargoDays,
      deflatedSharpeMin: rules.confirmation.deflatedSharpeMin,
      closeAfterHypotheses: rules.directions.closeAfterHypotheses,
      closeAfterBatchesWithoutLead: rules.directions.closeAfterBatchesWithoutLead,
      holdouts: rules.holdouts.map(({ id, market, start, end, kind }) => ({ id, market, start, end, kind })),
    },
    /** Committed campaign files, each with its budget, batches, directions and leads. */
    campaigns: research.campaigns,
    rounds: research.rounds,
    holdoutAudits: research.holdoutAudits,
    alpha: research.alpha,
    trials: report.trials,
    h1: { ...report.h1.holdout, clean: report.h1.clean },
    exposure,
  };
}

export type LinaStatus = Awaited<ReturnType<typeof loadLinaStatus>>;
