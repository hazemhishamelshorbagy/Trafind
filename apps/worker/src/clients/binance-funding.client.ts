/**
 * What: Reads USD-M Futures funding rates from Binance's public API.
 * Why: Paper trading needs the rate at one funding time; history sync needs
 * every event in a range, across pages.
 */
import { retry } from "../utils/retry.js";

const REQUEST_TIMEOUT = 10_000;
const FUNDING_PAGE_LIMIT = 1000;
const ONE_MINUTE_MS = 60_000;

export interface FundingRateEvent {
  symbol: string;
  /** Binance's timestamp rounded to the minute. */
  fundingTime: Date;
  fundingRate: string;
  /** Null when Binance has no mark price for the event (old history). */
  markPrice: string | null;
}

class BinanceFundingApiError extends Error {
  constructor(
    public readonly status: number,
    statusText: string
  ) {
    super(`Binance funding API error: ${status} ${statusText}`);
    this.name = "BinanceFundingApiError";
  }
}

/** Binance stamps many events a few milliseconds late (00:00:00.002). */
export function normalizeFundingTime(time: number): Date {
  return new Date(Math.round(time / ONE_MINUTE_MS) * ONE_MINUTE_MS);
}

function isNumericString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    Number.isFinite(Number(value))
  );
}

function parseFundingEvent(
  item: unknown,
  symbol: string
): { rawTime: number; event: FundingRateEvent } {
  const row = (item ?? {}) as Record<string, unknown>;
  const { fundingTime, fundingRate, markPrice } = row;

  if (
    row.symbol !== symbol ||
    typeof fundingTime !== "number" ||
    !Number.isSafeInteger(fundingTime) ||
    !isNumericString(fundingRate)
  ) {
    throw new Error(`Invalid Binance funding event for ${symbol}`);
  }

  return {
    rawTime: fundingTime,
    event: {
      symbol,
      fundingTime: normalizeFundingTime(fundingTime),
      fundingRate,
      markPrice:
        isNumericString(markPrice) && Number(markPrice) > 0 ? markPrice : null
    }
  };
}

async function requestFundingRates(
  symbol: string,
  startTime: number,
  endTime: number,
  limit: number
) {
  const params = new URLSearchParams({
    symbol,
    startTime: String(startTime),
    endTime: String(endTime),
    limit: String(limit)
  });
  const url = `https://fapi.binance.com/fapi/v1/fundingRate?${params}`;
  const data: unknown = await retry(
    async () => {
      const result = await fetch(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT)
      });

      if (!result.ok) {
        throw new BinanceFundingApiError(result.status, result.statusText);
      }

      return result.json();
    },
    {
      retries: 2,
      delay: 1000,
      shouldRetry: (error) =>
        !(error instanceof BinanceFundingApiError) ||
        error.status === 429 ||
        error.status >= 500
    }
  );

  if (!Array.isArray(data)) {
    throw new Error("Invalid Binance funding response");
  }

  return data.map((item) => parseFundingEvent(item, symbol));
}

export async function getBinanceFundingRateAt(
  symbol: string,
  fundingTime: number
) {
  // An exact-millisecond query misses events that Binance stamps slightly late.
  const events = await requestFundingRates(
    symbol,
    fundingTime,
    fundingTime + ONE_MINUTE_MS - 1,
    10
  );
  const match = events.find(
    ({ event }) => event.fundingTime.getTime() === fundingTime
  );

  if (!match) {
    throw new Error(`Binance funding rate not found at ${fundingTime}`);
  }

  return Number(match.event.fundingRate);
}

/** Yields every funding event from startTime to endTime (inclusive), oldest first. */
export async function* fetchBinanceFundingHistory(
  symbol: string,
  startTime: Date,
  endTime: Date
): AsyncGenerator<FundingRateEvent[]> {
  let cursor = startTime.getTime();
  const end = endTime.getTime();

  while (cursor <= end) {
    const page = await requestFundingRates(
      symbol,
      cursor,
      end,
      FUNDING_PAGE_LIMIT
    );

    if (page.length === 0) {
      return;
    }

    yield page.map(({ event }) => event);

    if (page.length < FUNDING_PAGE_LIMIT) {
      return;
    }

    const nextCursor = page[page.length - 1].rawTime + 1;
    if (nextCursor <= cursor) {
      throw new Error(`Binance funding pagination did not advance for ${symbol}`);
    }
    cursor = nextCursor;
  }
}
