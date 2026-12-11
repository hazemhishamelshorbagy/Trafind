/**
 * What: Saves and reads Quinn's discovery batches and their trials.
 * Why: The batch files and results in Git are the record; this copy lets the office show
 * them. Saving again updates rows; nothing is ever deleted, so rejected and failed trials stay.
 */
import { prisma } from "../client.js";
import type { MarketType } from "../generated/prisma/enums.js";
import type { InputJsonValue } from "../generated/prisma/internal/prismaNamespace.js";

export interface SaveResearchTrialInput {
  id: string;
  label: string;
  spec: InputJsonValue;
  neighbours: string[];
  verdict: string;
  reasons: string[];
  sample: number | null;
  netDouble: number | null;
  signalNetDouble: number | null;
  deflatedSharpe: number | null;
  holmP: number | null;
  noProfitShare: number | null;
}

export interface SaveResearchBatchInput {
  id: string;
  origin: string;
  template: string;
  axes: InputJsonValue;
  plannedOn: string;
  market: MarketType;
  family: string;
  idea: string;
  periodStart: string;
  periodEnd: string;
  runStatus: "NOT_RUN" | "FINISHED" | "FAILED";
  runAt: Date | null;
  runError: string | null;
  trialsCounted: number | null;
  refused: InputJsonValue;
  duplicates: number;
  trials: SaveResearchTrialInput[];
}

/** Adds or updates every batch and trial given, all or none. Never deletes. */
export async function saveResearchBatches(batches: readonly SaveResearchBatchInput[]): Promise<number> {
  const writes = batches.flatMap(({ trials, ...batch }) => [
    prisma.researchBatch.upsert({ where: { id: batch.id }, create: batch, update: batch }),
    ...trials.map((trial) => {
      const data = { ...trial, batchId: batch.id };
      return prisma.researchTrial.upsert({ where: { id: trial.id }, create: data, update: data });
    }),
  ]);
  await prisma.$transaction(writes);
  return batches.reduce((sum, { trials }) => sum + trials.length, 0);
}

/** Every batch, newest plan first, with its trials in batch order. */
export async function findResearchBatches() {
  const batches = await prisma.researchBatch.findMany({
    orderBy: [{ plannedOn: "desc" }, { id: "desc" }],
    include: { trials: { orderBy: { label: "asc" } } },
  });
  return batches.map(({ trials, ...batch }) => ({
    ...batch,
    trials: trials.map(({ netDouble, signalNetDouble, ...trial }) => ({
      ...trial,
      netDouble: netDouble === null ? null : Number(netDouble),
      signalNetDouble: signalNetDouble === null ? null : Number(signalNetDouble),
    })),
  }));
}
