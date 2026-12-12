/**
 * What: Which market data each past study, measurement and forward test has already used.
 * Why: A confirmatory test is only meaningful on data nobody has looked at. The study runner
 * refuses a confirmatory study whose deciding period touches a month listed here. Add an
 * entry in the same commit as a new study's rules (docs/strategy-research.md).
 */
import { monthsOf, type ResearchMarket, type StudyPeriod } from "@trafind/trading-core";
import { batchStudyId, readBatches } from "./batch-files.js";
import { BATCHES_DIR } from "./paths.js";

export type DataUse = "DEVELOPMENT" | "HIDDEN" | "MEASUREMENT" | "FORWARD";

export interface LedgerEntry {
  /** Study id as in candidates.ts, or "M1", "M2", "FT1". */
  study: string;
  market: ResearchMarket;
  /** Which coins, in words. */
  scope: string;
  period: StudyPeriod;
  use: DataUse;
}

const FUT = "USD_M_FUTURES" as const;
const P5 = "BTC, ETH, SOL, XRP, BNB";

const HAND_LEDGER: readonly LedgerEntry[] = [
  { study: "1", market: FUT, scope: P5, period: { start: "2024-10-14", end: "2026-06-10" }, use: "DEVELOPMENT" },
  { study: "1", market: FUT, scope: P5, period: { start: "2026-06-10", end: "2026-12-10" }, use: "HIDDEN" },
  { study: "2", market: FUT, scope: P5, period: { start: "2024-12-21", end: "2026-06-10" }, use: "DEVELOPMENT" },
  { study: "3", market: FUT, scope: P5, period: { start: "2021-01-01", end: "2024-10-14" }, use: "DEVELOPMENT" },
  { study: "4", market: FUT, scope: "20 most traded other coins", period: { start: "2025-03-20", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "5", market: FUT, scope: P5, period: { start: "2024-12-10", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "5", market: "SPOT", scope: P5, period: { start: "2024-12-10", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "6", market: FUT, scope: "10 coins per period", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "6", market: "SPOT", scope: "10 coins per period", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "7", market: FUT, scope: "20 most traded, point in time", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "8", market: FUT, scope: "20 most traded, point in time", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "9", market: FUT, scope: "SOL, BNB", period: { start: "2024-12-10", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "10", market: FUT, scope: "20 most traded, point in time", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "11", market: FUT, scope: "20 smaller coins", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "11", market: "SPOT", scope: "20 smaller coins", period: { start: "2024-12-10", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "12", market: FUT, scope: "20 most traded, point in time (study 8's list)", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "M1", market: FUT, scope: "671 contracts", period: { start: "2021-01-01", end: "2026-12-01" }, use: "MEASUREMENT" },
  { study: "M2", market: FUT, scope: "P5 hourly and the 50 most traded", period: { start: "2020-09-15", end: "2026-12-01" }, use: "MEASUREMENT" },
  { study: "M2", market: "SPOT", scope: P5, period: { start: "2024-10-01", end: "2026-12-01" }, use: "MEASUREMENT" },
  { study: "FT1", market: FUT, scope: "20 most traded and new contracts", period: { start: "2026-12-14", end: "2027-06-14" }, use: "FORWARD" },
  // Lina's smoke batch: each root measures its portion A, half of each block's coins (C4).
  // Lina's loop: roots measure their portion A, a lead's one descendant its portion B (C5a).
  { study: "c-futures-1-loop", market: FUT, scope: "study 8's 20 most traded, point in time; portions A and B of each root", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
  { study: "c-futures-1-b1", market: FUT, scope: "study 8's 20 most traded, point in time; portion A of each root", period: { start: "2021-01-01", end: "2026-12-10" }, use: "DEVELOPMENT" },
];

/** Each committed discovery batch uses its period of development data from the day it is committed. */
export const DATA_LEDGER: readonly LedgerEntry[] = [
  ...HAND_LEDGER,
  ...readBatches(BATCHES_DIR).map((batch): LedgerEntry => ({
    study: batchStudyId(batch), market: batch.market, scope: batch.universe, period: batch.period, use: "DEVELOPMENT",
  })),
];

/** Months of a market already used by other studies, with who used them. */
export function touchedMonths(market: ResearchMarket, exceptStudy?: string, ledger: readonly LedgerEntry[] = DATA_LEDGER) {
  const months = new Map<string, string[]>();
  for (const entry of ledger) {
    if (entry.market !== market || entry.study === exceptStudy) continue;
    for (const month of monthsOf(entry.period)) (months.get(month) ?? months.set(month, []).get(month)!).push(entry.study);
  }
  return months;
}

/** Months of `period` that other studies have used for `market`. */
export function seenMonths(market: ResearchMarket, period: StudyPeriod, exceptStudy?: string, ledger?: readonly LedgerEntry[]): string[] {
  const touched = touchedMonths(market, exceptStudy, ledger);
  return monthsOf(period).filter((month) => touched.has(month));
}
