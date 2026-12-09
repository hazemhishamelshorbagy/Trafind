/**
 * What: Saves and reads news headlines.
 * Why: The office shows them, and they become history that can be tested later.
 */
import { prisma } from "../client.js";
import type { NewsProvider } from "../generated/prisma/enums.js";

export interface SaveNewsItemInput {
  provider: NewsProvider;
  source: string;
  title: string;
  url: string;
  publishedAt: Date;
  availableAt: Date;
  symbols: string[];
}

/** The first copy of a link wins, so availableAt never moves. Returns the number added. */
export async function saveNewsItems(items: SaveNewsItemInput[]) {
  const { count } = await prisma.newsItem.createMany({ data: items, skipDuplicates: true });
  return count;
}

/** Newest first. */
export async function findNewsPublishedSince(since: Date, limit: number) {
  return prisma.newsItem.findMany({
    where: { publishedAt: { gte: since } },
    orderBy: { publishedAt: "desc" },
    take: limit
  });
}

/** When the newest headline of a provider, or of any provider, arrived. */
export async function findLatestNewsTime(provider?: NewsProvider): Promise<Date | null> {
  const { _max } = await prisma.newsItem.aggregate({
    where: { provider },
    _max: { availableAt: true }
  });
  return _max.availableAt;
}
