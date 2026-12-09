/**
 * What: Returns the crypto headlines of the last three days.
 * Why: The news reader shows them, and the market analyst reads them per coin.
 */
import type { RequestHandler } from "express";
import { findLatestNewsTime, findNewsPublishedSince } from "@trafind/database";
import { cacheFor } from "../services/data-status.js";
import { toNewsFeed } from "../services/news-feed.js";

const THREE_DAYS_MS = 3 * 24 * 60 * 60_000;
const MAX_STORED = 5000;
const MAX_SHOWN = 400;

const loadNews = cacheFor(60_000, async () => {
  const [headlines, latest] = await Promise.all([
    findNewsPublishedSince(new Date(Date.now() - THREE_DAYS_MS), MAX_STORED),
    findLatestNewsTime()
  ]);
  return {
    /** When the newest headline arrived, or null if none is stored. */
    lastArrivedAt: latest?.toISOString() ?? null,
    headlines: toNewsFeed(headlines, MAX_SHOWN)
  };
});

export const getNews: RequestHandler = async (_req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await loadNews() });
  } catch (error) {
    next(error);
  }
};
