/**
 * What: Reads mark price, premium index, and open interest from Binance.
 * Why: The API keeps open interest for only 30 days, so older values come from
 * Binance's public archive of daily files.
 */
import { crc32, inflateRawSync } from "node:zlib";
import { intervalDurationMs } from "@trafind/trading-core";
import { retry } from "../utils/retry.js";

const REQUEST_TIMEOUT = 15_000;
const API = "https://fapi.binance.com";
const ARCHIVE = "https://data.binance.vision/data/futures/um/daily/metrics";

export const INDEX_PAGE_LIMIT = 1000;
export const OPEN_INTEREST_PAGE_LIMIT = 500;

export type FuturesIndexKind = "MARK_PRICE" | "PREMIUM_INDEX";

export interface IndexCandle {
  openTime: number;
  closeTime: number;
  open: string;
  high: string;
  low: string;
  close: string;
}

export interface OpenInterestRow {
  time: number;
  openInterest: string;
  openInterestValue: string;
}

class BinanceFuturesDataError extends Error {
  constructor(
    public readonly status: number,
    path: string
  ) {
    super(`Binance Futures data error: ${status} for ${path}`);
    this.name = "BinanceFuturesDataError";
  }
}

async function request<T>(url: string, read: (response: Response) => Promise<T>): Promise<T> {
  return retry(
    async () => {
      const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
      if (!response.ok) {
        throw new BinanceFuturesDataError(response.status, new URL(url).pathname);
      }
      return read(response);
    },
    {
      retries: 2,
      delay: 1000,
      shouldRetry: (error) =>
        !(error instanceof BinanceFuturesDataError) ||
        error.status === 429 ||
        error.status >= 500
    }
  );
}

function isNumber(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value));
}

function toIndexCandle(item: unknown): IndexCandle {
  const [openTime, open, high, low, close, , closeTime] = Array.isArray(item) ? item : [];
  if (
    !Number.isSafeInteger(openTime) ||
    !Number.isSafeInteger(closeTime) ||
    ![open, high, low, close].every(isNumber) ||
    Number(low) > Math.min(Number(open), Number(close)) ||
    Number(high) < Math.max(Number(open), Number(close))
  ) {
    throw new Error("Invalid Binance index candle");
  }
  return { openTime, closeTime, open, high, low, close };
}

/** One page, oldest first. The newest candle may still be open. */
export async function getIndexCandles(
  symbol: string,
  kind: FuturesIndexKind,
  interval: "5m" | "1h",
  startTime: number,
  endTime: number
): Promise<IndexCandle[]> {
  const path = kind === "MARK_PRICE" ? "markPriceKlines" : "premiumIndexKlines";
  const candles = Math.floor((endTime - startTime) / intervalDurationMs(interval)) + 1;
  const params = new URLSearchParams({
    symbol,
    interval,
    startTime: String(startTime),
    endTime: String(endTime),
    // Binance charges by the requested limit, not by what it returns.
    limit: String(Math.min(INDEX_PAGE_LIMIT, candles))
  });
  const data: unknown = await request(`${API}/fapi/v1/${path}?${params}`, (r) => r.json());
  if (!Array.isArray(data)) {
    throw new Error("Invalid Binance index candle response");
  }
  return data.map(toIndexCandle);
}

/** Hourly open interest. Binance rejects a start more than 30 days ago. */
export async function getRecentOpenInterest(
  symbol: string,
  startTime: number,
  endTime: number
): Promise<OpenInterestRow[]> {
  const params = new URLSearchParams({
    symbol,
    period: "1h",
    startTime: String(startTime),
    endTime: String(endTime),
    limit: String(OPEN_INTEREST_PAGE_LIMIT)
  });
  const data: unknown = await request(`${API}/futures/data/openInterestHist?${params}`, (r) =>
    r.json()
  );
  if (!Array.isArray(data)) {
    throw new Error("Invalid Binance open interest response");
  }
  return data.map((item) => {
    const { timestamp, sumOpenInterest, sumOpenInterestValue } = (item ?? {}) as Record<
      string,
      unknown
    >;
    if (
      typeof timestamp !== "number" ||
      !Number.isSafeInteger(timestamp) ||
      !isNumber(sumOpenInterest) ||
      !isNumber(sumOpenInterestValue)
    ) {
      throw new Error(`Invalid Binance open interest for ${symbol}`);
    }
    return {
      time: timestamp,
      openInterest: sumOpenInterest,
      openInterestValue: sumOpenInterestValue
    };
  });
}

/** Reads the only file of a small ZIP and checks it against the stored checksum. */
export function unzipSingleFile(zip: Buffer): string {
  const invalid = new Error("Invalid Binance archive file");
  // The directory at the end has the sizes even when the file header does not.
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > zip.length || zip.readUInt16LE(end + 10) !== 1) {
    throw invalid;
  }
  const entry = zip.readUInt32LE(end + 16);
  if (entry + 46 > zip.length || zip.readUInt32LE(entry) !== 0x02014b50) {
    throw invalid;
  }
  const method = zip.readUInt16LE(entry + 10);
  const checksum = zip.readUInt32LE(entry + 16);
  const compressedSize = zip.readUInt32LE(entry + 20);
  const size = zip.readUInt32LE(entry + 24);
  const header = zip.readUInt32LE(entry + 42);
  if (method !== 8 || header + 30 > zip.length || size > 10_000_000) {
    throw invalid;
  }
  const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
  const content = inflateRawSync(zip.subarray(start, start + compressedSize), {
    maxOutputLength: size || 1
  });
  if (content.length !== size || crc32(content) !== checksum) {
    throw invalid;
  }
  return content.toString("utf8");
}

export function parseOpenInterestFile(csv: string, symbol: string): OpenInterestRow[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const columns = header.split(",");
  const [timeAt, symbolAt, amountAt, valueAt] = [
    "create_time",
    "symbol",
    "sum_open_interest",
    "sum_open_interest_value"
  ].map((name) => columns.indexOf(name));
  if (Math.min(timeAt, symbolAt, amountAt, valueAt) < 0) {
    throw new Error(`Unexpected open interest file columns for ${symbol}`);
  }

  return lines
    .map((line) => {
      const cells = line.split(",");
      const time = Date.parse(`${cells[timeAt]?.replace(" ", "T")}Z`);
      if (cells[symbolAt] !== symbol || !Number.isFinite(time)) {
        throw new Error(`Invalid open interest file row for ${symbol}`);
      }
      return { time, openInterest: cells[amountAt], openInterestValue: cells[valueAt] };
    })
    // A few archived rows have no value.
    .filter((row) => Number(row.openInterest) > 0 && Number(row.openInterestValue) > 0)
    .sort((a, b) => a.time - b.time);
}

/**
 * One UTC day of 5-minute values with the archive's own times, which can be
 * wrong (see restoreMeasurementTimes). Null when the archive has no such day.
 */
export async function getArchivedOpenInterest(
  symbol: string,
  dayStart: number
): Promise<OpenInterestRow[] | null> {
  const day = new Date(dayStart).toISOString().slice(0, 10);
  try {
    const zip = await request(`${ARCHIVE}/${symbol}/${symbol}-metrics-${day}.zip`, async (r) =>
      Buffer.from(await r.arrayBuffer())
    );
    return parseOpenInterestFile(unzipSingleFile(zip), symbol);
  } catch (error) {
    if (error instanceof BinanceFuturesDataError && error.status === 404) {
      return null;
    }
    throw error;
  }
}
