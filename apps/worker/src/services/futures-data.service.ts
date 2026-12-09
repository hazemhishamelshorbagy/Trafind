/**
 * What: Keeps hourly mark price, premium index, and open interest complete.
 * Why: Futures research needs two years of them. Only missing hours are
 * requested, so an interrupted download continues where it stopped.
 */
import {
  findFuturesIndexCandleTimes,
  findOpenInterestTimes,
  saveFuturesIndexCandles,
  saveOpenInterest
} from "@trafind/database";
import {
  getArchivedOpenInterest,
  getIndexCandles,
  getRecentOpenInterest,
  INDEX_PAGE_LIMIT,
  OPEN_INTEREST_PAGE_LIMIT,
  type FuturesIndexKind,
  type OpenInterestRow
} from "../clients/binance-futures-data.client.js";

const ONE_MINUTE_MS = 60_000;
const FIVE_MINUTES_MS = 5 * ONE_MINUTE_MS;
const ONE_HOUR_MS = 60 * ONE_MINUTE_MS;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

/** The same range as funding rates and backtest candles. */
export const FUTURES_DATA_HISTORY_DAYS = 800;
/** Between full checks, only this much is checked. */
const RECENT_DAYS = 2;
/** Binance publishes the newest value a little late. */
const PUBLISH_GRACE_MS = 10 * ONE_MINUTE_MS;
/** One day less than the API allows, so a slow run never crosses its limit. */
const OPEN_INTEREST_API_DAYS = 29;
const ARCHIVE_DAYS_AT_ONCE = 8;
/** Measured values fit the mark price within 0.5 basis points on a normal day. */
const MAX_FIT_ERROR = 0.0002;

export type FuturesSeries = FuturesIndexKind | "OPEN_INTEREST";

export interface FuturesDataResult {
  series: FuturesSeries;
  saved: number;
  /** Null when the download failed and the number is unknown. */
  missingHours: number | null;
  /** Archive days whose real measurement times could not be proven. */
  rejectedDays: string[];
  error?: unknown;
}

export function findMissingHours(stored: readonly Date[], start: number, end: number): number[] {
  const known = new Set(stored.map((time) => time.getTime()));
  const missing: number[] = [];
  for (let time = Math.ceil(start / ONE_HOUR_MS) * ONE_HOUR_MS; time <= end; time += ONE_HOUR_MS) {
    if (!known.has(time)) {
      missing.push(time);
    }
  }
  return missing;
}

/** Splits sorted hours into ranges that each fit in one page. */
export function toPages(hours: readonly number[], limit: number): { start: number; end: number }[] {
  const pages: { start: number; end: number }[] = [];
  for (const hour of hours) {
    const page = pages[pages.length - 1];
    if (page && hour - page.start < limit * ONE_HOUR_MS) {
      page.end = hour;
    } else {
      pages.push({ start: hour, end: hour });
    }
  }
  return pages;
}

/**
 * Binance's archive printed times five minutes before the real measurement
 * from April to November 2026, starting on different days per symbol. Trusting
 * them would show a strategy the future. Value divided by amount is the mark
 * price at the real moment, so the mark price tells which times are right.
 * Returns null if neither fits clearly.
 */
export function restoreMeasurementTimes(
  rows: readonly OpenInterestRow[],
  markPrices: ReadonlyMap<number, number>
): OpenInterestRow[] | null {
  const fitError = (shift: number) => {
    const errors = rows
      .flatMap((row) => {
        const mark = markPrices.get(row.time + shift);
        return mark === undefined
          ? []
          : [Math.abs(Number(row.openInterestValue) / Number(row.openInterest) / mark - 1)];
      })
      .sort((a, b) => a - b);
    return errors[Math.floor(errors.length / 2)] ?? Infinity;
  };
  const asPrinted = fitError(0);
  const shifted = fitError(FIVE_MINUTES_MS);
  const best = Math.min(asPrinted, shifted);

  if (best > MAX_FIT_ERROR || best * 2 >= Math.max(asPrinted, shifted)) {
    return null;
  }
  return shifted < asPrinted
    ? rows.map((row) => ({ ...row, time: row.time + FIVE_MINUTES_MS }))
    : [...rows];
}

const defaultDependencies = {
  getIndexCandles,
  getRecentOpenInterest,
  getArchivedOpenInterest,
  findIndexTimes: (symbol: string, kind: FuturesIndexKind, start: Date, end: Date) =>
    findFuturesIndexCandleTimes(symbol, kind, "H1", start, end),
  findOpenInterestTimes,
  saveIndexCandles: saveFuturesIndexCandles,
  saveOpenInterest,
  now: () => new Date(),
  shouldStop: () => false
};

export type FuturesDataDependencies = typeof defaultDependencies;

/**
 * Returns a sync function that checks a symbol's full history on first use and
 * daily after that, and the last two days in between.
 */
export function createFuturesDataSync(overrides: Partial<FuturesDataDependencies> = {}) {
  const deps = { ...defaultDependencies, ...overrides };
  const lastFullCheckAt = new Map<string, number>();

  async function fillIndexCandles(symbol: string, kind: FuturesIndexKind, missing: number[]) {
    let saved = 0;
    for (const { start, end } of toPages(missing, INDEX_PAGE_LIMIT)) {
      if (deps.shouldStop()) break;
      const candles = await deps.getIndexCandles(symbol, kind, "1h", start, end);
      const now = deps.now().getTime();
      saved += await deps.saveIndexCandles(
        candles
          .filter(({ closeTime }) => closeTime < now)
          .map(({ openTime, open, high, low, close }) => ({
            symbol,
            kind,
            interval: "H1" as const,
            openTime: new Date(openTime),
            open,
            high,
            low,
            close
          }))
      );
    }
    return saved;
  }

  async function saveHours(symbol: string, rows: readonly OpenInterestRow[]) {
    return deps.saveOpenInterest(
      rows
        .filter(({ time }) => time % ONE_HOUR_MS === 0)
        .map(({ time, ...values }) => ({ symbol, time: new Date(time), ...values }))
    );
  }

  async function readArchiveDay(symbol: string, day: number) {
    const rows = await deps.getArchivedOpenInterest(symbol, day);
    if (!rows || rows.length === 0) {
      return { day, rows: [], rejected: false };
    }
    const marks = await deps.getIndexCandles(symbol, "MARK_PRICE", "5m", day, day + ONE_DAY_MS);
    const restored = restoreMeasurementTimes(
      rows,
      new Map(marks.map(({ openTime, open }) => [openTime, Number(open)]))
    );
    return { day, rows: restored ?? [], rejected: restored === null };
  }

  async function fillOpenInterest(symbol: string, missing: number[]) {
    const apiStart = deps.now().getTime() - OPEN_INTEREST_API_DAYS * ONE_DAY_MS;
    const rejectedDays: string[] = [];
    let saved = 0;

    for (const { start, end } of toPages(
      missing.filter((hour) => hour >= apiStart),
      OPEN_INTEREST_PAGE_LIMIT
    )) {
      if (deps.shouldStop()) break;
      saved += await saveHours(symbol, await deps.getRecentOpenInterest(symbol, start, end));
    }

    // A file with shifted times holds the next day's midnight.
    const days = new Set<number>();
    for (const hour of missing.filter((time) => time < apiStart)) {
      const day = Math.floor(hour / ONE_DAY_MS) * ONE_DAY_MS;
      days.add(day);
      if (hour === day) {
        days.add(day - ONE_DAY_MS);
      }
    }
    // Newest first, because recent history is the most useful.
    const ordered = [...days].sort((a, b) => b - a);
    for (let index = 0; index < ordered.length; index += ARCHIVE_DAYS_AT_ONCE) {
      if (deps.shouldStop()) break;
      const batch = await Promise.all(
        ordered
          .slice(index, index + ARCHIVE_DAYS_AT_ONCE)
          .map((day) => readArchiveDay(symbol, day))
      );
      for (const { day, rejected } of batch) {
        if (rejected) rejectedDays.push(new Date(day).toISOString().slice(0, 10));
      }
      saved += await saveHours(symbol, batch.flatMap(({ rows }) => rows));
    }
    return { saved, rejectedDays };
  }

  return async function* syncFuturesData(symbol: string): AsyncGenerator<FuturesDataResult> {
    for (const series of ["MARK_PRICE", "PREMIUM_INDEX", "OPEN_INTEREST"] as const) {
      if (deps.shouldStop()) return;

      const key = `${symbol}:${series}`;
      const now = deps.now().getTime();
      const lastFull = lastFullCheckAt.get(key);
      const full = lastFull === undefined || now - lastFull >= ONE_DAY_MS;
      const start = now - (full ? FUTURES_DATA_HISTORY_DAYS : RECENT_DAYS) * ONE_DAY_MS;
      const newestHour = Math.floor((now - PUBLISH_GRACE_MS) / ONE_HOUR_MS) * ONE_HOUR_MS;
      // A candle is complete one hour after it opens; open interest is a moment.
      const end = series === "OPEN_INTEREST" ? newestHour : newestHour - ONE_HOUR_MS;
      const findMissing = async () =>
        findMissingHours(
          series === "OPEN_INTEREST"
            ? await deps.findOpenInterestTimes(symbol, new Date(start), new Date(end))
            : await deps.findIndexTimes(symbol, series, new Date(start), new Date(end)),
          start,
          end
        );

      try {
        const missing = await findMissing();
        const { saved, rejectedDays } =
          series === "OPEN_INTEREST"
            ? await fillOpenInterest(symbol, missing)
            : { saved: await fillIndexCandles(symbol, series, missing), rejectedDays: [] };
        if (deps.shouldStop()) return;

        const missingHours = missing.length === 0 ? 0 : (await findMissing()).length;
        if (full) {
          lastFullCheckAt.set(key, now);
        }
        yield { series, saved, missingHours, rejectedDays };
      } catch (error) {
        yield { series, saved: 0, missingHours: null, rejectedDays: [], error };
      }
    }
  };
}
