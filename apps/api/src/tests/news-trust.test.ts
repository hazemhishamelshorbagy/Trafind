/**
 * What: Tests the evidence labels, mostly with headlines Nora really collected.
 * Why: Copies, press releases and editions of one publisher must not look like proof.
 */
import { expect, test } from "vitest";
import { createTrustCheck } from "../services/news-trust.js";

function check(...items: [source: string, title: string, hour?: number][]) {
  const headlines = items.map(([source, title, hour = 0], index) => ({
    source,
    title,
    url: `https://example.com/${index}`,
    official: source === "SEC",
    publishedAt: new Date(Date.UTC(2026, 0, 1, hour))
  }));
  return createTrustCheck(headlines)(headlines[0].url);
}

const GAMESTOP = "GameStop Dumps Bitcoin at a $150 Million Loss";
const NYPOST = "GameStop dumps all of its Bitcoin at 20% loss as crypto slumps on fears of AI-powered hacks";
const SHACK = "GameStop (GME) dumps entire Bitcoin position at nearly $150 million loss";

test("three publishers with their own words are several; fewer are not", () => {
  const several = check(["gizmodo.com", GAMESTOP], ["nypost.com", NYPOST], ["shacknews.com", SHACK]);
  expect(several.level).toBe("several");
  expect(several.supporters.map(({ source }) => source)).toEqual(["nypost.com", "shacknews.com"]);
  expect(check(["gizmodo.com", GAMESTOP], ["nypost.com", NYPOST]).level).toBe("unconfirmed");
  expect(check(["gizmodo.com", GAMESTOP]).supporters).toEqual([]);
});

test("copies, editions of one publisher and old stories are not support", () => {
  expect(check(["a.com", GAMESTOP], ["b.com", GAMESTOP], ["c.com", `${GAMESTOP} | C News`]).supporters).toEqual([]);
  expect(check(["aol.com", GAMESTOP], ["aol.co.uk", NYPOST]).supporters).toEqual([]);
  expect(check(["a.com", GAMESTOP], ["b.com", NYPOST], ["c.com", NYPOST]).supporters).toHaveLength(1);
  expect(check(["a.com", GAMESTOP], ["b.com", NYPOST, 49]).supporters).toEqual([]);
});

test("different stories with common words do not match", () => {
  expect(
    check(
      ["a.com", "ADX, Grayscale launch Abu Dhabi’s first Bitcoin and Ethereum ETFs"],
      ["b.com", "Ethereum Gains Abu Dhabi Footholds as ETF Outflows Deepen"]
    ).supporters
  ).toEqual([]);
});

test("a press release stays one when another site copies it, even shortened", () => {
  const title = "Olenox Surpasses 110 BTC in Cumulative Reported Production as Mining";
  expect(
    check(["clevelandstar.com", `${title} Operations Sustain Improved Performance`], ["pr-inside.com", `${title} ...`])
  ).toMatchObject({ level: "careful", reason: expect.stringContaining("press release") });
});

test("warns about rumours, forecasts, adverts and disputed stories", () => {
  for (const title of [
    "Coinbase said to give its card Wall Street makeover",
    "Is XRP a Buy Right Now at a Price Below $1?",
    "Binance Promo vs Referral Code 2027"
  ]) {
    expect(check(["a.com", title]).level).toBe("careful");
  }
  const claim = "SEC approves Solana exchange fund from Example Capital";
  const denial = "SEC denies it approves exchange fund from Example Capital";
  expect(check(["a.com", claim], ["b.com", denial])).toMatchObject({
    level: "careful",
    reason: "b.com has a headline that disputes this.",
    supporters: []
  });
  expect(check(["b.com", denial], ["a.com", claim]).level).toBe("unconfirmed");
});

test("only the authority's own feed is official", () => {
  expect(check(["SEC", "SEC Proposes New Crypto Rules"]).level).toBe("official");
  expect(check(["sec-news.com", "SEC Proposes New Crypto Rules"]).level).toBe("unconfirmed");
});
