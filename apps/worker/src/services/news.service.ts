/**
 * What: Collects crypto headlines from every news source.
 * Why: The office reads them now, and stored headlines can be tested later.
 * Nothing here influences a trade.
 */
import { findLatestNewsTime, saveNewsItems, type SaveNewsItemInput } from "@trafind/database";
import {
  getArticleList,
  getFeedHeadlines,
  OFFICIAL_FEEDS,
  type Headline
} from "../clients/news.client.js";
import { findNewsTopics } from "./news-topics.js";

const ONE_MINUTE_MS = 60_000;
/** After a longer pause, older files are skipped. */
const MAX_CATCH_UP_MS = 24 * 60 * ONE_MINUTE_MS;
/** Files appear about two minutes after the minute in their name. */
const FILE_DELAY_MS = 4 * ONE_MINUTE_MS;
const FILES_AT_ONCE = 8;

export interface NewsResult {
  source: string;
  saved: number;
  error?: unknown;
}

const defaultDependencies = {
  getFeedHeadlines,
  getArticleList,
  findLatestNewsTime,
  saveNewsItems,
  now: () => new Date(),
  shouldStop: () => false
};

export type NewsDependencies = typeof defaultDependencies;

export function createNewsSync(
  symbols: readonly string[],
  overrides: Partial<NewsDependencies> = {}
) {
  const deps = { ...defaultDependencies, ...overrides };
  /** The next GDELT minute to read. */
  let nextMinute: number | undefined;

  function toItems(
    provider: SaveNewsItemInput["provider"],
    headlines: readonly Headline[],
    availableAt: Date,
    always = false
  ): SaveNewsItemInput[] {
    return headlines.flatMap(({ publishedAt, ...headline }) => {
      const topics =
        findNewsTopics(headline.title, symbols, provider !== "GDELT") ?? (always ? [] : null);
      return topics === null
        ? []
        : {
            ...headline,
            provider,
            availableAt,
            // Some sites print a time in the future.
            publishedAt: publishedAt > availableAt ? availableAt : publishedAt,
            symbols: topics
          };
    });
  }

  async function syncArticleLists(): Promise<number> {
    const now = deps.now().getTime();
    const end = Math.floor((now - FILE_DELAY_MS) / ONE_MINUTE_MS) * ONE_MINUTE_MS;
    // availableAt of a stored article leads back to its file, also after a restart.
    const latest = nextMinute ?? (await deps.findLatestNewsTime("GDELT"))?.getTime() ?? 0;
    nextMinute = Math.max(
      Math.floor(latest / ONE_MINUTE_MS) * ONE_MINUTE_MS - (nextMinute ? 0 : FILE_DELAY_MS),
      end - MAX_CATCH_UP_MS
    );

    let saved = 0;
    while (nextMinute <= end && !deps.shouldStop()) {
      const minutes: number[] = [];
      for (let i = 0; i < FILES_AT_ONCE && nextMinute + i * ONE_MINUTE_MS <= end; i++) {
        minutes.push(nextMinute + i * ONE_MINUTE_MS);
      }
      const items = await Promise.all(
        minutes.map(async (minute) =>
          toItems(
            "GDELT",
            (await deps.getArticleList(new Date(minute))) ?? [],
            new Date(minute + FILE_DELAY_MS)
          )
        )
      );
      saved += await deps.saveNewsItems(items.flat());
      // Only now, so a failed batch is read again.
      nextMinute += minutes.length * ONE_MINUTE_MS;
    }
    return saved;
  }

  return async function syncNews(): Promise<NewsResult[]> {
    const results: NewsResult[] = [];
    const run = async (source: string, task: () => Promise<number>) => {
      if (deps.shouldStop()) return;
      try {
        results.push({ source, saved: await task() });
      } catch (error) {
        results.push({ source, saved: 0, error });
      }
    };

    for (const feed of OFFICIAL_FEEDS) {
      await run(feed.source, async () =>
        deps.saveNewsItems(
          toItems(feed.provider, await deps.getFeedHeadlines(feed), deps.now(), feed.always)
        )
      );
    }
    await run("GDELT", syncArticleLists);
    return results;
  };
}
