/**
 * What: Measurement 1 of docs/strategy-research.md: how the Futures market changed from
 * December 2024, from Binance's public archive. It measures; it never trades.
 * Why: Studies 4 to 8 did much worse in the last two years. This replaces guesses with numbers.
 *
 *   npx tsx src/backtesting/market-change-measure.ts download   daily candles of every contract
 *   npx tsx src/backtesting/market-change-measure.ts measure    writes measure.json and prints it
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fetchArchive, inParallel, toMs } from "./study-history.js";

const DAY = 86_400_000;
const CACHE = fileURLToPath(new URL("../../.study-cache/measure-1/", import.meta.url));
const FIRST_MONTH = "2020-11";
const LAST_MONTH = "2026-11";
const BLOCKS = ["2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01", "2024-12-10", "2025-06-10", "2025-12-10", "2026-06-10", "2026-12-01"];
const LEFT_OUT = new Set([
  "USDC", "BUSD", "TUSD", "USDP", "PAX", "DAI", "FDUSD", "USDS", "USDSB", "SUSD", "UST", "USDE", "PYUSD",
  "XUSD", "USD1", "RLUSD", "BFUSD", "AEUR", "EUR", "EURI", "GBP", "AUD", "TRY", "BRL", "RUB", "UAH",
  "NGN", "ZAR", "PLN", "ARS", "JPY", "MXN", "COP", "CZK", "IDRT", "BIDR", "BVND", "PAXG", "XAUT",
  "WBTC", "WBETH", "BETH", "BNSOL", "U", "USDT", "BTCDOM", "DEFI", "FOOTBALL", "BLUEBIRD", "XAU", "XAG",
]);

/** [day, close, USDT volume] */
type Day = [number, number, number];
interface Contract {
  symbol: string;
  days: Day[];
}

/** A listing page, tried four times, because a long download meets dropped connections. */
async function fetchText(url: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) {
        throw new Error(`${response.status} for ${url}`);
      }
      return await response.text();
    } catch (error) {
      if (attempt === 3) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
    }
  }
}

async function listPrefixes(prefix: string, pattern: RegExp): Promise<string[]> {
  const found: string[] = [];
  let marker = "";
  for (;;) {
    const page = await fetchText(`https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=${prefix}&marker=${marker}`);
    found.push(...[...page.matchAll(pattern)].map((match) => match[1]));
    const next = page.match(/<NextMarker>([^<]+)/);
    if (!next || !page.includes("<IsTruncated>true")) {
      return found;
    }
    marker = encodeURIComponent(next[1]);
  }
}

async function readLabels() {
  const info = (await (await fetch("https://fapi.binance.com/fapi/v1/exchangeInfo")).json()) as {
    symbols: { symbol: string; underlyingType: string; underlyingSubType?: string[]; onboardDate: number }[];
  };
  return {
    notCoins: info.symbols.filter(({ underlyingType }) => underlyingType !== "COIN").map(({ symbol }) => symbol),
    memes: info.symbols.filter(({ underlyingSubType }) => underlyingSubType?.includes("Meme")).map(({ symbol }) => symbol),
    onboard: Object.fromEntries(info.symbols.map(({ symbol, onboardDate }) => [symbol, onboardDate])),
  };
}

async function download() {
  mkdirSync(`${CACHE}days`, { recursive: true });
  const labels = await readLabels();
  writeFileSync(`${CACHE}labels.json`, JSON.stringify(labels));
  const notCoins = new Set(labels.notCoins);
  const symbols = (
    await listPrefixes("data/futures/um/monthly/klines/", /<Prefix>data\/futures\/um\/monthly\/klines\/([^</]+)\/<\/Prefix>/g)
  ).filter((symbol) => {
    const coin = symbol.slice(0, -4);
    return /^[A-Z0-9]+USDT$/.test(symbol) && !LEFT_OUT.has(coin) && !/(UP|DOWN|BULL|BEAR)$/.test(coin) && !notCoins.has(symbol);
  });
  console.log("contracts", symbols.length);
  writeFileSync(`${CACHE}symbols.json`, JSON.stringify(symbols));
  let done = 0;
  await inParallel(
    symbols,
    async (symbol) => {
      const file = `${CACHE}days/${symbol}.json`;
      if (!existsSync(file)) {
        const keys = await fetchText(`https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?prefix=data/futures/um/monthly/klines/${symbol}/1d/`);
        const months = [...keys.matchAll(/-1d-(\d{4}-\d{2})\.zip<\/Key>/g)].map((m) => m[1]).filter((m) => m >= FIRST_MONTH && m <= LAST_MONTH);
        const texts = await inParallel(months, (month) => fetchArchive(`futures/um/monthly/klines/${symbol}/1d/${symbol}-1d-${month}.zip`), 4);
        const days = new Map<number, Day>();
        for (const line of texts.flatMap((text) => text?.split("\n") ?? [])) {
          const values = line.split(",");
          const time = toMs(Number(values[0]));
          if (values.length > 7 && Number.isFinite(time) && time > 0) {
            days.set(time, [time, Number(values[4]), Number(values[7])]);
          }
        }
        // Whether it traded before the window, so a listing is not mistaken for the window's start.
        const before = [...keys.matchAll(/-1d-(\d{4}-\d{2})\.zip<\/Key>/g)].some((m) => m[1] < FIRST_MONTH);
        writeFileSync(file, JSON.stringify({ before, days: [...days.values()].sort((a, b) => a[0] - b[0]) }));
      }
      if (++done % 50 === 0) {
        console.log("downloaded", done);
      }
    },
    8,
  );
}

const monthKey = (time: number) => new Date(time).toISOString().slice(0, 7);
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2 : NaN;
};
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const round = (value: number, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;

function loadContracts() {
  const symbols = JSON.parse(readFileSync(`${CACHE}symbols.json`, "utf8")) as string[];
  return symbols.map((symbol) => {
    const { before, days } = JSON.parse(readFileSync(`${CACHE}days/${symbol}.json`, "utf8")) as { before: boolean; days: Day[] };
    return { symbol, before, days, byDay: new Map(days.map((day) => [day[0], day])) };
  }).filter(({ days }) => days.length > 0);
}
type Loaded = ReturnType<typeof loadContracts>[number];

/** The close on `day`, or the last close before it if the contract stopped; null before it started. */
function closeOn(contract: Loaded, day: number): number | null {
  const exact = contract.byDay.get(day);
  if (exact) {
    return exact[1];
  }
  if (day < contract.days[0][0]) {
    return null;
  }
  let last: number | null = null;
  for (const [time, close] of contract.days) {
    if (time > day) {
      break;
    }
    last = close;
  }
  return last;
}

async function measure() {
  const contracts = loadContracts();
  const labels = JSON.parse(readFileSync(`${CACHE}labels.json`, "utf8")) as { memes: string[] };
  const memes = new Set(labels.memes);
  const btc = contracts.find(({ symbol }) => symbol === "BTCUSDT")!;
  const months: string[] = [];
  for (let cursor = new Date("2021-01-01"); monthKey(cursor.getTime()) <= LAST_MONTH; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) {
    months.push(monthKey(cursor.getTime()));
  }
  const monthStart = (month: string) => Date.parse(`${month}-01`);
  const monthEnd = (month: string) => {
    const next = new Date(monthStart(month));
    next.setUTCMonth(next.getUTCMonth() + 1);
    return next.getTime();
  };
  const volumeIn = (contract: Loaded, from: number, to: number) =>
    contract.days.reduce((sum, [time, , volume]) => (time >= from && time < to ? sum + volume : sum), 0);

  // 1 and 2: listings, contracts alive, and where the volume goes.
  const listedMonth = new Map(contracts.filter(({ before }) => !before).map((c) => [c.symbol, monthKey(c.days[0][0])]));
  const perMonth = months.map((month) => {
    const from = monthStart(month);
    const to = monthEnd(month);
    const volumes = contracts.map((c) => ({ symbol: c.symbol, volume: volumeIn(c, from, to) })).filter(({ volume }) => volume > 0).sort((a, b) => b.volume - a.volume);
    const all = volumes.reduce((sum, { volume }) => sum + volume, 0);
    const share = (pick: (entry: { symbol: string }, index: number) => boolean) =>
      round(volumes.filter(pick).reduce((sum, { volume }) => sum + volume, 0) / all);
    const others = volumes.filter(({ symbol }) => symbol !== "BTCUSDT" && symbol !== "ETHUSDT");
    const next18 = new Set(others.slice(0, 18).map(({ symbol }) => symbol));
    return {
      month,
      listed: [...listedMonth.values()].filter((value) => value === month).length,
      alive: contracts.filter((c) => c.days[0][0] < to && c.days[c.days.length - 1][0] >= to - DAY).length,
      btc: share(({ symbol }) => symbol === "BTCUSDT"),
      eth: share(({ symbol }) => symbol === "ETHUSDT"),
      next18: share(({ symbol }) => next18.has(symbol)),
      rest: share(({ symbol }) => symbol !== "BTCUSDT" && symbol !== "ETHUSDT" && !next18.has(symbol)),
      meme: share(({ symbol }) => memes.has(symbol)),
      volume: round(all / 1e9, 1),
      top20: volumes.slice(0, 20).map(({ symbol }) => symbol),
    };
  });

  // 3: funding of BTC, ETH, and the median of each month's 20 most traded.
  mkdirSync(`${CACHE}funding`, { recursive: true });
  const fundingJobs = [...new Set(perMonth.flatMap(({ month, top20 }) => [...top20, "BTCUSDT", "ETHUSDT"].map((symbol) => `${symbol} ${month}`)))];
  const fundingSums = new Map<string, number>();
  await inParallel(fundingJobs, async (job) => {
    const [symbol, month] = job.split(" ");
    const file = `${CACHE}funding/${symbol}-${month}.json`;
    if (!existsSync(file)) {
      const text = await fetchArchive(`futures/um/monthly/fundingRate/${symbol}/${symbol}-fundingRate-${month}.zip`);
      const rates = (text?.split("\n") ?? []).map((line) => line.split(",")).filter((v) => /^\d+$/.test(v[0])).map((v) => Number(v[2]));
      writeFileSync(file, JSON.stringify({ found: text !== null, sum: rates.reduce((a, b) => a + b, 0), events: rates.length }));
    }
    const { found, sum } = JSON.parse(readFileSync(file, "utf8")) as { found: boolean; sum: number };
    if (found) {
      fundingSums.set(job, sum);
    }
  }, 12);
  const yearly = (symbol: string, month: string) => {
    const sum = fundingSums.get(`${symbol} ${month}`);
    return sum === undefined ? null : round(sum * 12);
  };
  const funding = perMonth.map(({ month, top20 }) => ({
    month,
    btc: yearly("BTCUSDT", month),
    eth: yearly("ETHUSDT", month),
    top20: round(median(top20.map((symbol) => yearly(symbol, month)).filter((v): v is number => v !== null)), 4),
    missing: top20.filter((symbol) => yearly(symbol, month) === null).length,
  }));

  // 4: what a new contract does after listing.
  const listings = contracts
    .filter((c) => !c.before && c.days.length > 1 && c.days[0][0] >= Date.parse("2021-01-01") && c.days[0][0] < Date.parse("2026-06-01"))
    .map((c) => {
      const start = c.days[1][0];
      const base = c.days[1][1];
      const btcBase = closeOn(btc, start)!;
      const after = (n: number) => {
        const alone = closeOn(c, start + n * DAY)! / base - 1;
        return { alone, vsBtc: alone - (closeOn(btc, start + n * DAY)! / btcBase - 1) };
      };
      return { symbol: c.symbol, listed: new Date(c.days[0][0]).toISOString().slice(0, 10), d30: after(30), d90: after(90), d180: after(180) };
    });
  const halfOf = (date: string) => `${date.slice(0, 4)}-${date.slice(5, 7) <= "06" ? "H1" : "H2"}`;
  const halves = [...new Set(listings.map(({ listed }) => halfOf(listed)))].sort();
  const afterListing = halves.map((half) => {
    const group = listings.filter(({ listed }) => halfOf(listed) === half);
    return {
      half,
      count: group.length,
      d30: round(median(group.map(({ d30 }) => d30.alone))),
      d90: round(median(group.map(({ d90 }) => d90.alone))),
      d180: round(median(group.map(({ d180 }) => d180.alone))),
      d180VsBtc: round(median(group.map(({ d180 }) => d180.vsBtc))),
      halvedBy180: round(group.filter(({ d180 }) => d180.alone < -0.5).length / group.length),
    };
  });

  // 5: does strength last for a month.
  const topBy = (from: number, to: number, count: number, needs: (c: Loaded) => boolean) =>
    contracts.filter(needs).map((c) => ({ c, volume: volumeIn(c, from, to) })).filter(({ volume }) => volume > 0).sort((a, b) => b.volume - a.volume).slice(0, count).map(({ c }) => c);
  const strength = months.slice(1).map((month, index) => {
    const start = monthStart(month);
    const lastDay = start - DAY;
    const pool = topBy(monthStart(months[index]), start, 50, (c) => c.byDay.has(lastDay) && c.byDay.has(lastDay - 21 * DAY));
    const scored = pool
      .map((c) => ({ past: c.byDay.get(lastDay)![1] / c.byDay.get(lastDay - 21 * DAY)![1] - 1, next: closeOn(c, monthEnd(month) - DAY)! / c.byDay.get(lastDay)![1] - 1 }))
      .sort((a, b) => b.past - a.past);
    return { month, spread: round(mean(scored.slice(0, 10).map(({ next }) => next)) - mean(scored.slice(-10).map(({ next }) => next))), pool: scored.length };
  });

  // 6: small coins against Bitcoin, by block.
  const blockOf = (time: number) => BLOCKS.findIndex((start, index) => time >= Date.parse(start) && time < Date.parse(BLOCKS[index + 1] ?? "2100-01-01"));
  const blocks = BLOCKS.slice(0, -1).map((start, index) => {
    const from = Date.parse(start);
    const last = (index === 3 ? Date.parse("2024-12-10") : Date.parse(BLOCKS[index + 1])) - DAY;
    const pool = topBy(from - 30 * DAY, from, 50, (c) => c.symbol !== "BTCUSDT" && c.byDay.has(from - DAY));
    const btcReturn = closeOn(btc, last)! / closeOn(btc, from - DAY)! - 1;
    const returns = pool.map((c) => closeOn(c, last)! / closeOn(c, from - DAY)! - 1);
    const inBlock = strength.filter(({ month }) => blockOf(monthStart(month)) === index);
    return {
      start,
      btcReturn: round(btcReturn),
      medianReturn: round(median(returns)),
      beatBtc: round(returns.filter((value) => value > btcReturn).length / returns.length),
      strengthSpread: round(mean(inBlock.map(({ spread }) => spread))),
      listedPerMonth: round(mean(perMonth.filter(({ month }) => blockOf(monthStart(month)) === index).map(({ listed }) => listed)), 1),
    };
  });

  const result = { perMonth: perMonth.map(({ top20, ...rest }) => rest), funding, afterListing, strength, blocks, listings: listings.length };
  writeFileSync(`${CACHE}measure.json`, JSON.stringify(result));
  console.table(blocks);
  console.table(afterListing);
  const byYear = (rows: { month: string }[], pick: (row: never) => number | null) =>
    Object.fromEntries(
      [...new Set(rows.map(({ month }) => month.slice(0, 4)))].map((year) => [
        year,
        round(mean(rows.filter(({ month }) => month.startsWith(year)).map((row) => pick(row as never)).filter((v): v is number => v !== null)), 3),
      ]),
    );
  console.log("listed per month", byYear(perMonth, (r: { listed: number }) => r.listed));
  console.log("alive at year end", Object.fromEntries(perMonth.filter(({ month }) => month.endsWith("-12") || month === LAST_MONTH).map(({ month, alive }) => [month, alive])));
  console.log("BTC share", byYear(perMonth, (r: { btc: number }) => r.btc));
  console.log("ETH share", byYear(perMonth, (r: { eth: number }) => r.eth));
  console.log("next 18 share", byYear(perMonth, (r: { next18: number }) => r.next18));
  console.log("rest share", byYear(perMonth, (r: { rest: number }) => r.rest));
  console.log("meme share", byYear(perMonth, (r: { meme: number }) => r.meme));
  console.log("volume bn a month", byYear(perMonth, (r: { volume: number }) => r.volume));
  console.log("funding BTC", byYear(funding, (r: { btc: number | null }) => r.btc));
  console.log("funding ETH", byYear(funding, (r: { eth: number | null }) => r.eth));
  console.log("funding top 20 median", byYear(funding, (r: { top20: number }) => r.top20));
  console.log("funding files missing", funding.reduce((sum, { missing }) => sum + missing, 0));
}

const [command] = process.argv.slice(2);
if (command === "download") {
  await download();
} else if (command === "measure") {
  await measure();
} else {
  throw new Error("Use download or measure");
}
