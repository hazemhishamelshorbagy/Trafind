/**
 * What: Turns stored headlines into the list the office shows.
 * Why: Many sites republish one article, and readers need it once.
 */
import { createTrustCheck } from "./news-trust.js";

export interface StoredHeadline {
  title: string;
  url: string;
  source: string;
  provider: string;
  publishedAt: Date;
  symbols: string[];
}

/** Ignores punctuation and a trailing site name, such as " | Example News". */
function titleKey(title: string): string {
  return title
    .replace(/^(.{25,}?)\s+[|–—-]\s+[^|–—-]{1,40}$/, "$1")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Expects the newest first and keeps the earliest copy, which is closest to the origin. */
export function toNewsFeed(headlines: readonly StoredHeadline[], limit: number) {
  const unique = new Map<string, StoredHeadline & { copies: number }>();
  for (const headline of headlines) {
    const key = titleKey(headline.title) || headline.url;
    const copies = (unique.get(key)?.copies ?? 0) + 1;
    unique.set(key, { ...headline, copies });
  }
  // Headlines that are not shown still count as evidence.
  const checkTrust = createTrustCheck(
    headlines.map((headline) => ({ ...headline, official: headline.provider !== "GDELT" }))
  );
  return [...unique.values()]
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
    .slice(0, limit)
    .map(({ title, url, source, publishedAt, symbols, copies }) => ({
      title,
      url,
      source,
      publishedAt: publishedAt.toISOString(),
      symbols,
      copies,
      trust: checkTrust(url)
    }));
}
