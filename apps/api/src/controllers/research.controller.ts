/**
 * What: Returns Quinn's discovery batches and every trial in them, rejected and failed included.
 * Why: The office shows what generated research tried and what became of it. Read-only: the
 * rows are copies of committed files (`pnpm research:sync`), and nothing here runs or decides.
 */
import type { RequestHandler } from "express";
import { findResearchBatches } from "@trafind/database";
import { cacheFor } from "../services/data-status.js";

const loadDiscovery = cacheFor(60_000, async () => {
  const batches = await findResearchBatches();
  return {
    batches: batches.map(({ runAt, createdAt: _created, updatedAt, ...batch }) => ({
      ...batch,
      runAt: runAt?.toISOString() ?? null,
      syncedAt: updatedAt.toISOString(),
      trials: batch.trials.map(({ createdAt: _c, updatedAt: _u, batchId: _b, ...trial }) => trial),
    })),
  };
});

export const getDiscovery: RequestHandler = async (_req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await loadDiscovery() });
  } catch (error) {
    next(error);
  }
};
