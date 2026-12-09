/**
 * What: Keeps stored USD-M Futures funding history complete and current.
 * Why: Futures backtests are only as good as the funding they replay. Funding
 * intervals differ by symbol and change over time, so missing events cannot be
 * computed from a fixed schedule. Instead the whole range is downloaded again
 * once a day, which takes a few requests and fills any hole.
 */
import {
  findFundingRatesByTimeRange,
  findLatestFundingRate,
  saveFundingRates
} from "@trafind/database";
import { fetchBinanceFundingHistory } from "../clients/binance-funding.client.js";

const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 60 * ONE_MINUTE_MS;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

/** A little over two years, so a two-year backtest has room for warm-up. */
export const FUNDING_HISTORY_DAYS = 800;
/** The longest interval Binance uses; anything longer is a hole. */
const MAX_FUNDING_INTERVAL_MS = 8 * ONE_HOUR_MS;
/** Time allowed for Binance to publish the newest event. */
const PUBLISH_GRACE_MS = 10 * ONE_MINUTE_MS;

export interface FundingGap {
  /** Last event before the hole. */
  after: Date;
  /** First event after the hole, or the check time if the newest events are missing. */
  before: Date;
}

export interface FundingSyncResult {
  mode: "full" | "incremental";
  saved: number;
  stored: number;
  firstFundingTime: Date | null;
  gaps: FundingGap[];
  /** Hours between the two newest events, or null with fewer than two. */
  latestIntervalHours: number | null;
}

/**
 * Finds stretches longer than 8 hours without funding, including up to `now`.
 * A shorter hole in a 1h or 4h symbol is not visible here; the daily full
 * download is what fills those.
 */
export function findFundingGaps(times: Date[], now: Date): FundingGap[] {
  const gaps: FundingGap[] = [];

  for (let i = 1; i < times.length; i++) {
    if (times[i].getTime() - times[i - 1].getTime() > MAX_FUNDING_INTERVAL_MS) {
      gaps.push({ after: times[i - 1], before: times[i] });
    }
  }

  const last = times[times.length - 1];
  if (
    last &&
    now.getTime() - last.getTime() > MAX_FUNDING_INTERVAL_MS + PUBLISH_GRACE_MS
  ) {
    gaps.push({ after: last, before: now });
  }

  return gaps;
}

export interface FundingSyncDependencies {
  fetchHistory: typeof fetchBinanceFundingHistory;
  save: typeof saveFundingRates;
  findLatest: (symbol: string) => Promise<{ fundingTime: Date } | null>;
  findRange: (
    symbol: string,
    startTime: Date,
    endTimeExclusive: Date
  ) => Promise<{ fundingTime: Date }[]>;
  now: () => Date;
}

const defaultDependencies: FundingSyncDependencies = {
  fetchHistory: fetchBinanceFundingHistory,
  save: saveFundingRates,
  findLatest: findLatestFundingRate,
  findRange: findFundingRatesByTimeRange,
  now: () => new Date()
};

/**
 * Returns a sync function that downloads a symbol's full history on first use
 * and daily after that, and only new events in between. A failed full sync is
 * not recorded, so the next call retries the whole range.
 */
export function createFundingRateSync(
  overrides: Partial<FundingSyncDependencies> = {}
) {
  const deps = { ...defaultDependencies, ...overrides };
  const lastFullSyncAt = new Map<string, number>();

  return async function syncFundingRates(
    symbol: string
  ): Promise<FundingSyncResult> {
    const now = deps.now();
    const historyStart = new Date(
      now.getTime() - FUNDING_HISTORY_DAYS * ONE_DAY_MS
    );
    const lastFull = lastFullSyncAt.get(symbol);
    const full =
      lastFull === undefined || now.getTime() - lastFull >= ONE_DAY_MS;
    const latest = full ? null : await deps.findLatest(symbol);
    const startTime = latest
      ? new Date(latest.fundingTime.getTime() + ONE_MINUTE_MS)
      : historyStart;

    let saved = 0;
    for await (const page of deps.fetchHistory(symbol, startTime, now)) {
      saved += await deps.save(page);
    }

    const rows = await deps.findRange(
      symbol,
      historyStart,
      new Date(now.getTime() + ONE_MINUTE_MS)
    );
    const times = rows.map((row) => row.fundingTime);

    if (full) {
      lastFullSyncAt.set(symbol, now.getTime());
    }

    return {
      mode: full ? "full" : "incremental",
      saved,
      stored: times.length,
      firstFundingTime: times[0] ?? null,
      gaps: findFundingGaps(times, now),
      latestIntervalHours:
        times.length < 2
          ? null
          : (times[times.length - 1].getTime() -
              times[times.length - 2].getTime()) /
            ONE_HOUR_MS
    };
  };
}
