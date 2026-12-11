/**
 * What: Saves and reads the coins chosen for the weekly long-short idea.
 * Why: The choice is made from volume before a date and must never change later,
 * so the live portfolio and the archive replay use the same stored list.
 */
import { prisma } from "../client.js";

export interface FuturesUniverseEntry {
  symbol: string;
  /** Median daily USDT volume, as a decimal string. */
  medianVolume: string;
}

/** Stores a choice once; a second save for the same time keeps the first. */
export async function saveFuturesUniverse(chosenAt: Date, entries: FuturesUniverseEntry[]) {
  const result = await prisma.futuresUniverse.createMany({
    data: entries.map(({ symbol, medianVolume }, index) => ({ chosenAt, rank: index + 1, symbol, medianVolume })),
    skipDuplicates: true,
  });
  return result.count;
}

/** The newest choice made at or before `at`, best first; empty when there is none. */
export async function findLatestFuturesUniverse(at: Date = new Date()) {
  const latest = await prisma.futuresUniverse.findFirst({
    where: { chosenAt: { lte: at } },
    orderBy: { chosenAt: "desc" },
    select: { chosenAt: true },
  });
  if (!latest) {
    return { chosenAt: null, symbols: [] as string[] };
  }
  const rows = await prisma.futuresUniverse.findMany({
    where: { chosenAt: latest.chosenAt },
    orderBy: { rank: "asc" },
  });
  return { chosenAt: latest.chosenAt, symbols: rows.map(({ symbol }) => symbol) };
}

/** The choice made exactly at `chosenAt`, best first; empty when none was made. */
export async function findFuturesUniverseAt(chosenAt: Date) {
  const rows = await prisma.futuresUniverse.findMany({ where: { chosenAt }, orderBy: { rank: "asc" } });
  return rows.map(({ symbol }) => symbol);
}
