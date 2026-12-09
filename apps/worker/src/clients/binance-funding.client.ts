/**
 * What: Reads USD-M Futures funding rates from Binance's public API.
 * Why: Paper trading and history sync both need every event in a range,
 * across pages, at the times Binance really charged it.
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

/**
 * Rates keyed by funding time, from startTime to endTime (inclusive). Reading
 * the events that happened needs no schedule, so 1h and 4h contracts and
 * schedule changes are covered.
 */
export async function getBinanceFundingRates(
  symbol: string,
  startTime: Date,
  endTime: Date
): Promise<Map<number, number>> {
  const rates = new Map<number, number>();
  // Extend the end so an event stamped slightly late is still included.
  const end = new Date(endTime.getTime() + ONE_MINUTE_MS / 2 - 1);

  for await (const page of fetchBinanceFundingHistory(symbol, startTime, end)) {
    for (const event of page) {
      rates.set(event.fundingTime.getTime(), Number(event.fundingRate));
    }
  }

  return rates;
}
