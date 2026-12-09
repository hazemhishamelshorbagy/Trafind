/**
 * What: Tests how republished headlines are merged.
 * Why: One article on many sites must not look like a lot of news.
 */
import { expect, test } from "vitest";
import { toNewsFeed } from "../services/news-feed.js";

const headline = (title: string, hour: number) => ({
  provider: "GDELT",
  title,
  url: `https://example.com/${hour}`,
  source: "example.com",
  publishedAt: new Date(Date.UTC(2026, 0, 1, hour)),
  symbols: []
});

test("copies become one headline, at its earliest time", () => {
  const feed = toNewsFeed(
    [
      headline("More than 80 crypto firms commit to new rules | Example News", 9),
      headline("Bitcoin - up", 8),
      headline("Bitcoin - down", 7),
      headline("More than 80 crypto firms commit to new rules", 5)
    ],
    10
  );
  expect(feed.map(({ title, copies }) => [title, copies])).toEqual([
    ["Bitcoin - up", 1],
    ["Bitcoin - down", 1],
    ["More than 80 crypto firms commit to new rules", 2]
  ]);
  expect(toNewsFeed([headline("A", 2), headline("B", 1)], 1).map(({ title }) => title)).toEqual(["A"]);
});
