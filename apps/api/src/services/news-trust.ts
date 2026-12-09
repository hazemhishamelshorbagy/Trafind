/**
 * What: Weighs the evidence behind each headline: who says it, and who else does.
 * Why: Titles alone can't prove news true or fake, so people see the evidence.
 * Nothing here influences a trade. Evidence grows after publication, so research
 * must recompute it from headlines whose availableAt had passed.
 */
export type TrustLevel = "official" | "several" | "unconfirmed" | "careful";

export interface Trust {
  level: TrustLevel;
  reason: string;
  /** Other publishers with the same story in their own words. */
  supporters: { source: string; title: string; url: string }[];
}

export interface TrustInput {
  title: string;
  url: string;
  source: string;
  official: boolean;
  publishedAt: Date;
}

/** Publishers needed, including the headline's own. An untested choice. */
const SEVERAL_PUBLISHERS = 3;
const SAME_STORY_MS = 48 * 60 * 60_000;
/** Strict on purpose: missing a match is safer than inventing support. */
const MIN_SHARED_WORDS = 3;
const MIN_SHARED_PART = 0.5;
/** Titles this alike are one text on two sites, not two reports. */
const COPY_PART = 0.8;

const PRESS_RELEASE_PUBLISHERS = new Set([
  "prnewswire", "businesswire", "globenewswire", "accesswire", "newsfilecorp",
  "openpr", "einpresswire", "einnews", "prweb", "pr-inside", "prlog"
]);

const DISPUTE = /\b(?:denies|debunk(?:s|ed)|refutes?|hoax|fake news|false (?:claims?|reports?|rumou?rs?))\b/i;

const WARNINGS: [RegExp, string][] = [
  [
    /\b(?:promo|referral|bonus) codes?\b|\bsponsored\b|\bpresale\b|\b\d{2,}x (?:gains?|returns?|potential)\b/i,
    "The title reads like an advert."
  ],
  [
    /\brumou?rs?\b|\brumou?red\b|\breportedly\b|\bunconfirmed\b|\bsaid to\b|\bsources say\b/i,
    "The title speaks of a rumour or an unproven claim."
  ],
  [
    /\bpredict(?:s|ed|ions?)?\b|\bforecasts?\b|\bprice targets?\b|\b(?:could|will|may|might) (?:hit|reach|soar|explode|crash|surge)\b|\ba buy\b|\bshould you (?:buy|sell)\b|\bi'd buy\b|\bto buy (?:now|right now|today)\b/i,
    "The title is about a forecast or an opinion, not an event."
  ]
];

/** Words that say little about which story this is. */
const COMMON_WORDS = new Set(
  (
    "a an and are as at be been but by can for from had has have he her here his how in into is it its " +
    "just more most new news not now of off on or our out over says said she so than that the their " +
    "them they this to today up us was we week were what when where which who why will with you your " +
    "after ahead amid before day during first year latest update " +
    "bitcoin btc ethereum eth solana sol xrp ripple bnb binance crypto cryptocurrency cryptocurrencies " +
    "cryptos blockchain stablecoin stablecoins coin coins token tokens etf etfs digital asset assets market " +
    "markets price prices stock stocks trading trader traders investor investors"
  ).split(" ")
);

function storyWords(title: string): Set<string> {
  return new Set(
    title
      // A trailing site name is not part of the story.
      .replace(/^(.{25,}?)\s+[|–—-]\s+[^|–—-]{1,40}$/, "$1")
      .toLowerCase()
      .replace(/['’]s?\b/g, "")
      .replace(/(\d)[,.](?=\d)/g, "$1")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 1 && !COMMON_WORDS.has(word))
      .map((word) => (word.length > 3 ? word.replace(/(?<!s)s$/, "") : word))
  );
}

/** "aol" for aol.com and aol.co.uk: editions of one publisher don't confirm each other. */
function publisherOf(source: string): string {
  const parts = source.toLowerCase().split(".");
  if (parts.length === 1) return parts[0];
  parts.pop();
  if (parts.length > 1 && ["co", "com", "net", "org", "gov", "ac"].includes(parts.at(-1)!)) {
    parts.pop();
  }
  return parts.at(-1)!;
}

function countShared(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared;
}

function isCopy(a: Set<string>, b: Set<string>): boolean {
  const shared = countShared(a, b);
  if (shared < MIN_SHARED_WORDS) return false;
  if (shared / (a.size + b.size - shared) >= COPY_PART) return true;
  // Some sites cut a long title or put the company's name in front.
  const [short, long] = a.size < b.size ? [a, b] : [b, a];
  return short.size >= 5 && [...long].join(" ").includes([...short].join(" "));
}

/** Give it every stored headline, copies included: they show where a text came from. */
export function createTrustCheck(headlines: readonly TrustInput[]) {
  const known = headlines.map((headline) => {
    const publisher = publisherOf(headline.source);
    const warning = headline.official
      ? undefined
      : PRESS_RELEASE_PUBLISHERS.has(publisher)
        ? "It comes from a press release site, where companies publish their own text."
        : WARNINGS.find(([pattern]) => pattern.test(headline.title))?.[1];
    return {
      headline,
      publisher,
      warning,
      words: storyWords(headline.title),
      disputes: DISPUTE.test(headline.title)
    };
  });
  const byUrl = new Map(known.map((item) => [item.headline.url, item]));

  return function checkTrust(url: string): Trust {
    const own = byUrl.get(url);
    if (!own) throw new Error("This headline is not in the list");
    if (own.headline.official) {
      return { level: "official", reason: "Published by the authority itself.", supporters: [] };
    }

    const sameStory = known.filter((other) => {
      if (
        other.publisher === own.publisher ||
        Math.abs(other.headline.publishedAt.getTime() - own.headline.publishedAt.getTime()) >
          SAME_STORY_MS
      ) {
        return false;
      }
      const shared = countShared(own.words, other.words);
      return (
        shared >= MIN_SHARED_WORDS &&
        shared / Math.min(own.words.size, other.words.size) >= MIN_SHARED_PART
      );
    });
    const copies = sameStory.filter(({ words }) => isCopy(own.words, words));

    const supporting: typeof known = [];
    for (const other of sameStory) {
      if (
        !other.warning &&
        other.disputes === own.disputes &&
        !copies.includes(other) &&
        !supporting.some(
          ({ publisher, words }) => publisher === other.publisher || isCopy(words, other.words)
        )
      ) {
        supporting.push(other);
      }
    }
    const result = (level: TrustLevel, reason: string): Trust => ({
      level,
      reason,
      supporters: supporting.map(({ headline: { source, title, url } }) => ({ source, title, url }))
    });

    const dispute = own.disputes ? undefined : sameStory.find(({ disputes }) => disputes);
    if (dispute) {
      return result("careful", `${dispute.headline.source} has a headline that disputes this.`);
    }
    // A copy of a press release is still a press release.
    const warning = own.warning ?? copies.find((copy) => copy.warning)?.warning;
    if (warning) return result("careful", warning);
    if (supporting.length + 1 >= SEVERAL_PUBLISHERS) {
      return result("several", `${supporting.length} other publishers report it in their own words.`);
    }
    return result(
      "unconfirmed",
      supporting.length === 0
        ? "No other publisher's title matches it closely."
        : "Only one other publisher's title matches it closely."
    );
  };
}
