/**
 * What: Tests headline reading, coin matching, and resuming after a failure.
 * Why: Wrong topics mislead readers, and a wrong time would let research see the future.
 */
import { describe, expect, test } from "vitest";
import type { SaveNewsItemInput } from "@trafind/database";
import { parseArticleList, parseFeed, type Headline } from "../../clients/news.client.js";
import { findNewsTopics } from "../news-topics.js";
import { createNewsSync } from "../news.service.js";

const SYMBOLS = ["SOLUSDT", "BTCUSDT", "ETHUSDT", "BNBUSDT", "XRPUSDT", "LINKUSDT"];
const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 9, 12);

describe("findNewsTopics", () => {
  test.each([
    ["Bitcoin and Ethereum fall after the Fed decision", ["BTCUSDT", "ETHUSDT"]],
    ["Binance lists a new token", ["BNBUSDT"]],
    ["Crypto firms commit to new rules", []],
    ["LINK leads crypto gains", ["LINKUSDT"]],
    ["Dogecoin and other cryptocurrencies rally", []]
  ])("%s", (title, topics) => expect(findNewsTopics(title, SYMBOLS)).toEqual(topics));

  test.each([
    "The ripple effect of higher rates",
    "ETH Zurich opens a new laboratory",
    "Costa del Sol expects a busy summer",
    "Airbnb raises its forecast",
    "Flaws found in internet cryptography",
    "LINK between sleep and health"
  ])("ignores: %s", (title) => expect(findNewsTopics(title, SYMBOLS)).toBeNull());

  test("digital assets mean crypto only for US authorities", () => {
    const title = "New rules for digital asset custody";
    expect(findNewsTopics(title, SYMBOLS)).toBeNull();
    expect(findNewsTopics(title, SYMBOLS, true)).toEqual([]);
  });

  test("a coin that is not traded here is market news", () => {
    expect(findNewsTopics("Bitcoin rises", ["SOLUSDT"])).toEqual([]);
  });
});

test("feeds are decoded, and unsafe or incomplete items are dropped", () => {
  const item = (title: string, link: string, date = "Wed, 09 Dec 2026 19:00:00 GMT") =>
    `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate></item>`;
  expect(
    parseFeed(
      [
        item("<![CDATA[Rates &amp; more]]>", "<![CDATA[https://example.com/a]]>"),
        item("  It&#8217;s\n official ", "https://example.com/b"),
        item("Script", "javascript:alert(1)"),
        item("No date", "https://example.com/c", "soon")
      ].join(""),
      "SEC"
    )
  ).toEqual([
    {
      title: "Rates & more",
      url: "https://example.com/a",
      source: "SEC",
      publishedAt: new Date("2026-12-09T19:00:00Z")
    },
    expect.objectContaining({ title: "It\u2019s official" })
  ]);
});

test("article lists keep English articles from sites that allow collection", () => {
  const line = (url: string, lang = "en") =>
    JSON.stringify({ title: "Bitcoin", url, lang, date: "2026-12-09T10:00:00.000Z" });
  expect(
    parseArticleList(
      [
        line("https://www.example.com/a"),
        line("https://example.com/b", "es"),
        line("https://cointelegraph.com/c"),
        line("https://www.theblock.co/d"),
        "{broken",
        "null",
        ""
      ].join("\n")
    ).map(({ source, url }) => [source, url])
  ).toEqual([["example.com", "https://www.example.com/a"]]);
});

describe("createNewsSync", () => {
  function setup() {
    const state = { now: NOW, read: [] as number[], failAt: 0, stored: [] as SaveNewsItemInput[] };
    const create = () =>
      createNewsSync(SYMBOLS, {
        now: () => new Date(state.now),
        getFeedHeadlines: async ({ source }): Promise<Headline[]> => {
          if (source === "SEC") throw new Error("SEC unavailable");
          return [
            {
              title: "A plain statement",
              url: `https://example.com/${source}`,
              source,
              publishedAt: new Date(NOW + 60 * MINUTE)
            }
          ];
        },
        getArticleList: async (minute) => {
          if (+minute === state.failAt) throw new Error("GDELT unavailable");
          state.read.push(+minute);
          return +minute % (15 * MINUTE) === 0
            ? [
                {
                  title: "Bitcoin moves",
                  url: `https://example.com/${+minute}`,
                  source: "example.com",
                  publishedAt: new Date(+minute - 30 * MINUTE)
                }
              ]
            : null;
        },
        findLatestNewsTime: async () => {
          const times = state.stored
            .filter(({ provider }) => provider === "GDELT")
            .map(({ availableAt }) => +availableAt);
          return times.length ? new Date(Math.max(...times)) : null;
        },
        saveNewsItems: async (items) => {
          const fresh = items.filter(({ url }) => !state.stored.some((item) => item.url === url));
          state.stored.push(...fresh);
          return fresh.length;
        }
      });
    return { state, create };
  }

  test("one failing source does not stop the others", async () => {
    const { state, create } = setup();
    const results = await create()();
    expect(results.map(({ source, error }) => [source, error !== undefined])).toEqual([
      ["Federal Reserve", false],
      ["SEC", true],
      ["CFTC", false],
      ["GDELT", false]
    ]);
    // The Fed always counts, the CFTC only when the title is about crypto.
    const official = state.stored.filter(({ provider }) => provider !== "GDELT");
    expect(official.map(({ provider }) => provider)).toEqual(["FEDERAL_RESERVE"]);
    expect(official[0].publishedAt).toEqual(new Date(NOW));
  });

  test("an article is never available before its file was", async () => {
    const { state, create } = setup();
    await create()();
    const articles = state.stored.filter(({ provider }) => provider === "GDELT");
    expect(articles.length).toBe(96);
    for (const { url, availableAt } of articles) {
      expect(+availableAt).toBe(Number(url.split("/").pop()) + 4 * MINUTE);
      expect(+availableAt).toBeLessThanOrEqual(NOW);
    }
  });

  test("a failed minute is read again, and later runs read only new minutes", async () => {
    const { state, create } = setup();
    const sync = create();
    state.failAt = NOW - 100 * MINUTE;
    expect((await sync())[3].error).toBeDefined();
    const failed = state.failAt;
    state.failAt = 0;
    await sync();
    expect(state.read).toContain(failed);

    state.read = [];
    state.now += 5 * MINUTE;
    await sync();
    expect(state.read.length).toBe(5);

    // A restarted worker continues from the newest stored article.
    state.read = [];
    await create()();
    expect(state.read.length).toBeLessThan(20);
  });
});
