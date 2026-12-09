import { afterEach, describe, expect, test, vi } from "vitest";
import {
  fetchBinanceFundingHistory,
  getBinanceFundingRates,
  normalizeFundingTime
} from "../binance-funding.client.js";

const HOUR = 3_600_000;
const START = Date.UTC(2026, 0, 1);

type Row = Record<string, unknown>;

function row(fundingTime: number, overrides: Row = {}): Row {
  return {
    symbol: "SOLUSDT",
    fundingTime,
    fundingRate: "0.00010000",
    markPrice: "100.00000000",
    ...overrides
  };
}

/** Serves rows the way Binance does: inclusive range, oldest first, limited. */
function serve(rows: Row[]) {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    requests.push(url);
    const query = (name: string) => Number(url.searchParams.get(name));
    return Response.json(
      rows
        .filter(
          (item) =>
            Number(item.fundingTime) >= query("startTime") &&
            Number(item.fundingTime) <= query("endTime")
        )
        .slice(0, query("limit"))
    );
  });
  return requests;
}

async function collect(start: number, end: number) {
  const events = [];
  for await (const page of fetchBinanceFundingHistory(
    "SOLUSDT",
    new Date(start),
    new Date(end)
  )) {
    events.push(...page);
  }
  return events;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getBinanceFundingRates", () => {
  test.each([0, 2, 26])("finds an event stamped %i ms late", async (late) => {
    serve([row(START + late, { fundingRate: "-0.00004784" })]);
    const rates = await getBinanceFundingRates("SOLUSDT", new Date(START), new Date(START));
    expect([...rates]).toEqual([[START, -0.00004784]]);
  });

  test("returns the events that happened when the schedule changes", async () => {
    const hours = [0, 8, 12, 13, 14];
    serve([row(START - HOUR), ...hours.map((h) => row(START + h * HOUR + 3)), row(START + 15 * HOUR)]);
    const rates = await getBinanceFundingRates(
      "SOLUSDT",
      new Date(START),
      new Date(START + 14 * HOUR)
    );
    expect([...rates.keys()]).toEqual(hours.map((h) => START + h * HOUR));
  });
});

describe("fetchBinanceFundingHistory", () => {
  test("reads every page once, with late timestamps normalized", async () => {
    const rows = Array.from({ length: 2_500 }, (_, i) =>
      row(START + i * 8 * HOUR + (i % 27))
    );
    const requests = serve(rows);
    const events = await collect(START, START + 2_500 * 8 * HOUR);

    expect(requests).toHaveLength(3);
    expect(events.map((event) => event.fundingTime.getTime())).toEqual(
      rows.map((_, i) => START + i * 8 * HOUR)
    );
  });

  test("keeps the rate text exact and stores a blank mark price as null", async () => {
    serve([row(START, { fundingRate: "0.00000001", markPrice: "" })]);
    expect(await collect(START, START + HOUR)).toEqual([
      {
        symbol: "SOLUSDT",
        fundingTime: new Date(START),
        fundingRate: "0.00000001",
        markPrice: null
      }
    ]);
  });

  test.each([
    { fundingRate: "" },
    { fundingRate: "abc" },
    { symbol: "BTCUSDT" }
  ])("rejects a malformed event: %o", async (overrides) => {
    serve([row(START, overrides)]);
    await expect(collect(START, START + HOUR)).rejects.toThrow(
      /Invalid Binance funding event/
    );
  });
});

test("normalizeFundingTime rounds to the minute in both directions", () => {
  expect(normalizeFundingTime(START + 26).getTime()).toBe(START);
  expect(normalizeFundingTime(START - 3).getTime()).toBe(START);
});
