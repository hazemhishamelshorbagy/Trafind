/**
 * What: Reads headlines from official US feeds and GDELT's open article list.
 * Why: These sources allow automated reading. Most crypto news sites forbid it,
 * so check a site's terms before adding it.
 */
import { gunzipSync } from "node:zlib";
import { retry } from "../utils/retry.js";

const REQUEST_TIMEOUT = 30_000;
const MAX_UNPACKED_BYTES = 200_000_000;
const GDELT_ARTICLES = "https://data.gdeltproject.org/gdeltv3/gal";

export const OFFICIAL_FEEDS = [
  {
    provider: "FEDERAL_RESERVE",
    source: "Federal Reserve",
    url: "https://www.federalreserve.gov/feeds/press_monetary.xml",
    // Every interest rate decision matters to crypto, whatever its title says.
    always: true
  },
  {
    provider: "SEC",
    source: "SEC",
    url: "https://www.sec.gov/news/pressreleases.rss",
    always: false
  },
  {
    provider: "CFTC",
    source: "CFTC",
    url: "https://www.cftc.gov/RSS/RSSGP/rssgp.xml",
    always: false
  }
] as const;

export type OfficialFeed = (typeof OFFICIAL_FEEDS)[number];

/** Their terms forbid automated collection, also when another list carries them. */
const FORBIDDEN_DOMAINS = ["cointelegraph.com", "decrypt.co", "theblock.co"];

export interface Headline {
  title: string;
  url: string;
  publishedAt: Date;
  source: string;
}

class NewsRequestError extends Error {
  constructor(
    public readonly status: number,
    url: string
  ) {
    super(`News request failed: ${status} for ${url}`);
    this.name = "NewsRequestError";
  }
}

async function download(url: string): Promise<Buffer> {
  return retry(
    async () => {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT),
        headers: { "User-Agent": "news-reader/1.0" }
      });
      if (!response.ok) {
        throw new NewsRequestError(response.status, url);
      }
      return Buffer.from(await response.arrayBuffer());
    },
    {
      retries: 2,
      delay: 1000,
      shouldRetry: (error) => !(error instanceof NewsRequestError) || error.status >= 500
    }
  );
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " "
};

function cleanText(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (entity, decimal, hex, name) => {
      if (name) {
        return NAMED_ENTITIES[name.toLowerCase()] ?? entity;
      }
      const code = decimal ? Number(decimal) : parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Null unless every part is usable. Links are shown to people, so only web links pass. */
function toHeadline(title: string, link: string, date: string, source?: string): Headline | null {
  const publishedAt = new Date(date);
  const url = URL.canParse(link) ? new URL(link) : null;
  if (
    !title ||
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.href.length > 1000 ||
    !Number.isFinite(publishedAt.getTime())
  ) {
    return null;
  }
  return {
    title: title.slice(0, 500),
    url: url.href,
    publishedAt,
    source: (source ?? url.hostname.replace(/^www\./, "")).slice(0, 120)
  };
}

export function parseFeed(xml: string, source: string): Headline[] {
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const read = (tag: string) =>
      cleanText(item.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? "");
    return toHeadline(read("title"), read("link"), read("pubDate"), source) ?? [];
  });
}

/** English articles from one file, which has one JSON object per line. */
export function parseArticleList(lines: string): Headline[] {
  return lines.split("\n").flatMap((line) => {
    let article: Record<string, unknown>;
    try {
      article = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return [];
    }
    const { title, url, date, lang } = article ?? {};
    if (
      lang !== "en" ||
      typeof title !== "string" ||
      typeof url !== "string" ||
      typeof date !== "string"
    ) {
      return [];
    }
    const headline = toHeadline(cleanText(title), url, date);
    const host = headline && new URL(headline.url).hostname;
    return headline &&
      !FORBIDDEN_DOMAINS.some((domain) => host === domain || host!.endsWith(`.${domain}`))
      ? headline
      : [];
  });
}

export async function getFeedHeadlines({ url, source }: OfficialFeed): Promise<Headline[]> {
  const headlines = parseFeed((await download(url)).toString("utf8"), source);
  if (headlines.length === 0) {
    throw new Error(`The ${source} feed has no readable headlines`);
  }
  return headlines;
}

/** GDELT writes a file for some minutes only. Null when this minute has none. */
export async function getArticleList(minute: Date): Promise<Headline[] | null> {
  const name = minute.toISOString().replace(/[-:T]/g, "").slice(0, 12);
  try {
    const file = await download(`${GDELT_ARTICLES}/${name}00.gal.json.gz`);
    return parseArticleList(
      gunzipSync(file, { maxOutputLength: MAX_UNPACKED_BYTES }).toString("utf8")
    );
  } catch (error) {
    if (error instanceof NewsRequestError && error.status === 404) {
      return null;
    }
    throw error;
  }
}
