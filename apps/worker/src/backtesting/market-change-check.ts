/**
 * What: Checks measurement 1 against a second source: Binance's live Futures API instead of
 * the archive files.
 * Why: The archive can miss files or label them wrongly. If both sources agree, the numbers
 * describe the market and not a gap in the files.
 *
 *   npx tsx src/backtesting/market-change-check.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CACHE = fileURLToPath(new URL("../../.study-cache/measure-1/", import.meta.url));
const API = "https://fapi.binance.com/fapi/v1";
const DAY = 86_400_000;
const get = async <T>(path: string): Promise<T> => (await fetch(`${API}/${path}`)).json() as Promise<T>;
const pct = (value: number) => `${(100 * value).toFixed(2)}%`;

// 1. Listing dates: Binance's onboard date against the first archived day, for contracts trading today.
const { onboard } = JSON.parse(readFileSync(`${CACHE}labels.json`, "utf8")) as { onboard: Record<string, number> };
const symbols = JSON.parse(readFileSync(`${CACHE}symbols.json`, "utf8")) as string[];
let same = 0;
let compared = 0;
const differ: string[] = [];
for (const symbol of symbols) {
  const { before, days } = JSON.parse(readFileSync(`${CACHE}days/${symbol}.json`, "utf8")) as { before: boolean; days: [number][] };
  const date = onboard[symbol];
  if (before || !days.length || !date || date < Date.parse("2021-01-01")) {
    continue;
  }
  compared++;
  if (Math.abs(days[0][0] - Math.floor(date / DAY) * DAY) <= DAY) {
    same++;
  } else if (differ.length < 8) {
    differ.push(`${symbol} archive ${new Date(days[0][0]).toISOString().slice(0, 10)} onboard ${new Date(date).toISOString().slice(0, 10)}`);
  }
}
console.log(`listing dates: ${same} of ${compared} within a day`, differ.join("; "));

// 2. BTC's monthly volume: the archive's daily sum against the API's monthly candle.
const btcDays = (JSON.parse(readFileSync(`${CACHE}days/BTCUSDT.json`, "utf8")) as { days: [number, number, number][] }).days;
const monthly = await get<string[][]>(`klines?symbol=BTCUSDT&interval=1M&startTime=${Date.parse("2021-01-01")}&limit=72`);
const volumeGaps = monthly
  .filter(([time]) => Number(time) < Date.parse("2026-12-01"))
  .map(([time, , , , , , , quote]) => {
    const month = new Date(Number(time)).toISOString().slice(0, 7);
    const archive = btcDays.filter(([day]) => new Date(day).toISOString().startsWith(month)).reduce((sum, [, , v]) => sum + v, 0);
    return Math.abs(archive / Number(quote) - 1);
  });
console.log(`BTC monthly volume: ${volumeGaps.length} months, largest difference ${pct(Math.max(...volumeGaps))}`);

// 3. Funding: the API's events for BTC, ETH and SOL in four months, against the archive's sums.
for (const symbol of ["BTCUSDT", "ETHUSDT", "SOLUSDT"]) {
  for (const month of ["2021-05", "2023-03", "2025-02", "2026-10"]) {
    const from = Date.parse(`${month}-01`);
    const to = new Date(from);
    to.setUTCMonth(to.getUTCMonth() + 1);
    const events = await get<{ fundingRate: string }[]>(`fundingRate?symbol=${symbol}&startTime=${from}&endTime=${to.getTime() - 1}&limit=1000`);
    const api = events.reduce((sum, { fundingRate }) => sum + Number(fundingRate), 0);
    let archive = NaN;
    try {
      archive = (JSON.parse(readFileSync(`${CACHE}funding/${symbol}-${month}.json`, "utf8")) as { sum: number }).sum;
    } catch {
      // Not among that month's 20 most traded, so not downloaded.
    }
    console.log(`funding ${symbol} ${month}: API ${pct(api * 12)} a year (${events.length} events), archive ${Number.isNaN(archive) ? "not used" : pct(archive * 12)}`);
  }
}

// 4. After listing: the 180-day return of five listings, from the API's daily candles.
const sample = symbols
  .map((symbol) => ({ symbol, ...(JSON.parse(readFileSync(`${CACHE}days/${symbol}.json`, "utf8")) as { before: boolean; days: [number, number][] }) }))
  .filter(({ before, days }) => !before && days.length > 181 && days[0][0] >= Date.parse("2022-01-01") && days[0][0] < Date.parse("2026-06-01"))
  .filter((_, index) => index % 60 === 0)
  .slice(0, 5);
for (const { symbol, days } of sample) {
  const candles = await get<string[][]>(`klines?symbol=${symbol}&interval=1d&startTime=${days[1][0]}&limit=181`);
  const archive = days.find(([day]) => day === days[1][0] + 180 * DAY)![1] / days[1][1] - 1;
  const api = Number(candles[180][4]) / Number(candles[0][4]) - 1;
  console.log(`after listing ${symbol}: archive ${pct(archive)}, API ${pct(api)}`);
}
