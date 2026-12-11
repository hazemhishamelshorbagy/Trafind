/**
 * What: Downloads long candle and funding history into a local folder and loads it.
 * Why: Study 6 needs six years of 15-minute candles for two markets. The database keeps
 * about two years, and a study must not change what the running system stores. Binance's
 * public archive is used, because the API can be very slow for this much history.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import {
  intervalDurationMs,
  isFundingTime,
  type Candle,
  type CandleIntervalName,
} from "@trafind/trading-core";
import { getBinanceFundingRates } from "../clients/binance-funding.client.js";
import type { BinanceMarketType } from "../types/market.types.js";

const CACHE = fileURLToPath(new URL("../../.study-cache/study-6/", import.meta.url));

type Row = [time: number, open: number, high: number, low: number, close: number, volume: number];
export interface HistoryRange {
  start: number;
  end: number;
}

/**
 * Studies name files by the range's first day. Another folder names them by both ends, because
 * forward test 1's history grows and an older file must not stand in for a longer range.
 */
const rangeName = ({ start, end }: HistoryRange, folder?: string) =>
  folder ? `${new Date(start).toISOString().slice(0, 13)}-${new Date(end).toISOString().slice(0, 13)}` : new Date(start).toISOString().slice(0, 10);
const candleFile = (symbol: string, market: BinanceMarketType, interval: string, range: HistoryRange, folder?: string) =>
  `${folder ?? CACHE}${symbol}-${market}-${interval}-${rangeName(range, folder)}.json`;
const fundingFile = (symbol: string, range: HistoryRange, folder?: string) =>
  `${folder ?? CACHE}${symbol}-funding-${rangeName(range, folder)}.json`;

const ARCHIVE = "https://data.binance.vision/data";
const MONTH_MS = 31 * 86_400_000;

/** The single file of a zip archive, as Binance packs them. */
function unzipSingle(zip: Buffer): string {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const directory = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(directory + 10);
  const size = zip.readUInt32LE(directory + 20);
  const header = zip.readUInt32LE(directory + 42);
  const data = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
  const packed = zip.subarray(data, data + size);
  return (method === 0 ? packed : inflateRawSync(packed)).toString("utf8");
}

/** The file's text, or null if Binance has no such file. */
export async function fetchArchive(path: string): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(`${ARCHIVE}/${path}`, { signal: AbortSignal.timeout(60_000) });
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`${response.status} for ${path}`);
      }
      return unzipSingle(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      if (attempt === 3) {
        throw error;
      }
      await wait(2000);
    }
  }
}

/** Months, then days of the last month, that cover the range. */
function archiveParts({ start, end }: HistoryRange): string[] {
  const parts: string[] = [];
  const cursor = new Date(start);
  cursor.setUTCDate(1);
  const lastMonth = new Date(end - 1).toISOString().slice(0, 7);
  for (; cursor.toISOString().slice(0, 7) < lastMonth; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) {
    parts.push(cursor.toISOString().slice(0, 7));
  }
  for (let day = Date.parse(`${lastMonth}-01`); day < end; day += 86_400_000) {
    parts.push(new Date(day).toISOString().slice(0, 10));
  }
  return parts;
}

/** Times since 2025 are written in microseconds in Spot files. */
export const toMs = (time: number) => (time > 1e14 ? Math.floor(time / 1000) : time);

export async function inParallel<T>(items: string[], work: (item: string) => Promise<T>, width = 6): Promise<T[]> {
  const results: T[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]);
      }
    }),
  );
  return results;
}

/** Reads Binance's public archive, which is much faster than the API for long history. */
export async function downloadCandles(
  symbol: string,
  market: BinanceMarketType,
  interval: CandleIntervalName,
  range: HistoryRange,
  cache?: string,
): Promise<void> {
  const file = candleFile(symbol, market, interval, range, cache);
  if (existsSync(file)) {
    return;
  }
  const folder = market === "SPOT" ? "spot" : "futures/um";
  const texts = await inParallel(archiveParts(range), (part) =>
    fetchArchive(
      `${folder}/${part.length === 7 ? "monthly" : "daily"}/klines/${symbol}/${interval}/${symbol}-${interval}-${part}.zip`,
    ),
  );
  const rows: Row[] = [];
  for (const line of texts.flatMap((text) => text?.split("\n") ?? [])) {
    const values = line.split(",");
    const time = toMs(Number(values[0]));
    if (values.length > 5 && Number.isFinite(time) && time >= range.start && time < range.end) {
      rows.push([time, +values[1], +values[2], +values[3], +values[4], +values[5]]);
    }
  }
  // Some monthly files miss whole days that the daily files have.
  const perDay = new Map<number, number>();
  for (const [time] of rows) {
    perDay.set(time - (time % 86_400_000), (perDay.get(time - (time % 86_400_000)) ?? 0) + 1);
  }
  const first = rows.reduce((least, [time]) => Math.min(least, time), Infinity);
  const expected = 86_400_000 / intervalDurationMs(interval);
  const incomplete: string[] = [];
  for (let day = first - (first % 86_400_000); day < range.end; day += 86_400_000) {
    if ((perDay.get(day) ?? 0) < expected) {
      incomplete.push(new Date(day).toISOString().slice(0, 10));
    }
  }
  const days = await inParallel(incomplete, (day) =>
    fetchArchive(`${folder}/daily/klines/${symbol}/${interval}/${symbol}-${interval}-${day}.zip`),
  );
  for (const line of days.flatMap((text) => text?.split("\n") ?? [])) {
    const values = line.split(",");
    const time = toMs(Number(values[0]));
    if (values.length > 5 && Number.isFinite(time) && time >= range.start && time < range.end) {
      rows.push([time, +values[1], +values[2], +values[3], +values[4], +values[5]]);
    }
  }
  rows.sort((left, right) => left[0] - right[0]);
  mkdirSync(cache ?? CACHE, { recursive: true });
  writeFileSync(file, JSON.stringify(rows.filter((row, index) => index === 0 || row[0] !== rows[index - 1][0])));
}

/** Monthly archive files, and the API for the days after the last one. */
export async function downloadFunding(symbol: string, range: HistoryRange, folder?: string): Promise<void> {
  const file = fundingFile(symbol, range, folder);
  if (existsSync(file)) {
    return;
  }
  const months = archiveParts(range).filter((part) => part.length === 7);
  const texts = await inParallel(months, (month) =>
    fetchArchive(`futures/um/monthly/fundingRate/${symbol}/${symbol}-fundingRate-${month}.zip`),
  );
  const rates = new Map<number, number>();
  for (const line of texts.flatMap((text) => text?.split("\n") ?? [])) {
    const [time, , rate] = line.split(",");
    const at = Math.round(Number(time) / 60_000) * 60_000;
    if (Number.isFinite(at) && at > 0 && rate !== undefined && at >= range.start && at < range.end) {
      rates.set(at, Number(rate));
    }
  }
  const archived = months.length ? Date.parse(`${months[months.length - 1]}-01`) + MONTH_MS : range.start;
  const rest = new Date(Math.min(archived, range.end)).toISOString().slice(0, 7);
  // Binance has no archive file for some months (TON in 2026); the API has them.
  const absent = months.filter((_, index) => texts[index] === null).map((month) => ({ from: Date.parse(`${month}-01`), to: Date.parse(`${month}-01`) + MONTH_MS }));
  for (const { from, to } of [...absent, { from: Date.parse(`${rest}-01`), to: range.end }]) {
    for (const [time, rate] of await getBinanceFundingRates(symbol, new Date(Math.max(from, range.start)), new Date(Math.min(to, range.end) - 1))) {
      if (time >= range.start && time < range.end) {
        rates.set(time, rate);
      }
    }
  }
  mkdirSync(folder ?? CACHE, { recursive: true });
  writeFileSync(file, JSON.stringify([...rates].sort((left, right) => left[0] - right[0])));
}

/**
 * Candles from the first one Binance has to the last. A missing candle repeats the
 * previous close with no volume.
 */
export function loadHistoryCandles(
  symbol: string,
  market: BinanceMarketType,
  interval: CandleIntervalName,
  range: HistoryRange,
  folder?: string,
): { candles: Candle[]; missing: number[] } {
  const rows = JSON.parse(readFileSync(candleFile(symbol, market, interval, range, folder), "utf8")) as Row[];
  return fillMissingCandles(rows, intervalDurationMs(interval));
}

export function fillMissingCandles(rows: Row[], ms: number): { candles: Candle[]; missing: number[] } {
  const candles: Candle[] = [];
  const missing: number[] = [];
  let expected = rows[0]?.[0] ?? 0;
  for (const [time, open, high, low, close, volume] of rows) {
    if (time < expected || time % ms !== 0) {
      throw new Error(`Unexpected candle at ${new Date(time).toISOString()}`);
    }
    for (; expected < time; expected += ms) {
      const last = candles[candles.length - 1].close;
      missing.push(expected);
      candles.push({
        openTime: new Date(expected),
        closeTime: new Date(expected + ms - 1),
        open: last,
        high: last,
        low: last,
        close: last,
        volume: 0,
      });
    }
    candles.push({ openTime: new Date(time), closeTime: new Date(time + ms - 1), open, high, low, close, volume });
    expected += ms;
  }
  return { candles, missing };
}

/** Every funding event. A missing 8-hour event between the first and last candle counts as zero. */
export function loadHistoryFunding(symbol: string, range: HistoryRange, candles: Candle[], folder?: string) {
  const rates = new Map(JSON.parse(readFileSync(fundingFile(symbol, range, folder), "utf8")) as [number, number][]);
  const missing: number[] = [];
  for (const { openTime } of candles) {
    if (isFundingTime(openTime) && !rates.has(openTime.getTime())) {
      missing.push(openTime.getTime());
      rates.set(openTime.getTime(), 0);
    }
  }
  return { rates, missing };
}
