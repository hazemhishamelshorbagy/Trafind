import { describe, expect, test } from "vitest";
import type { FundingRateEvent } from "../../clients/binance-funding.client.js";
import { createFundingRateSync, findFundingGaps } from "../funding-rate.service.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 9, 1);

function every(hours: number, from: number, to: number): Date[] {
  const times: Date[] = [];
  for (let time = from; time <= to; time += hours * HOUR) {
    times.push(new Date(time));
  }
  return times;
}

/** In-memory exchange and table, with a clock the test can move. */
function setup(exchange: Date[]) {
  const stored = new Map<number, Date>();
  const starts: number[] = [];
  const state = { now: NOW, fail: false };
  const sorted = () => [...stored.values()].sort((a, b) => +a - +b);

  const sync = createFundingRateSync({
    now: () => new Date(state.now),
    async *fetchHistory(symbol, start, end) {
      starts.push(+start);
      const events: FundingRateEvent[] = exchange
        .filter((time) => time >= start && time <= end)
        .map((fundingTime) => ({
          symbol,
          fundingTime,
          fundingRate: "0.0001",
          markPrice: null
        }));
      const half = Math.ceil(events.length / 2);
      yield events.slice(0, half);
      if (state.fail) {
        throw new Error("Binance unavailable");
      }
      yield events.slice(half);
    },
    async save(events) {
      const before = stored.size;
      events.forEach((event) => stored.set(+event.fundingTime, event.fundingTime));
      return stored.size - before;
    },
    findLatest: async () => {
      const last = sorted().at(-1);
      return last ? { fundingTime: last } : null;
    },
    findRange: async (_symbol, start, end) =>
      sorted()
        .filter((time) => time >= start && time < end)
        .map((fundingTime) => ({ fundingTime }))
  });

  return { sync, stored, starts, state };
}

describe("findFundingGaps", () => {
  const start = Date.UTC(2026, 0, 1);

  test("accepts schedules that change between 8h, 4h and 1h", () => {
    const times = [
      ...every(8, start, start + DAY),
      ...every(4, start + DAY + 4 * HOUR, start + 2 * DAY),
      ...every(1, start + 2 * DAY + HOUR, start + 3 * DAY)
    ];
    expect(findFundingGaps(times, new Date(start + 3 * DAY + HOUR))).toEqual([]);
  });

  test("reports a missing 8h event and missing newest events", () => {
    const times = every(8, start, start + 2 * DAY);
    const [removed] = times.splice(2, 1);
    const now = new Date(start + 3 * DAY);
    expect(findFundingGaps(times, now)).toEqual([
      { after: new Date(+removed - 8 * HOUR), before: new Date(+removed + 8 * HOUR) },
      { after: new Date(start + 2 * DAY), before: now }
    ]);
  });

  test("allows Binance a few minutes to publish the newest event", () => {
    const times = every(8, start, start + DAY);
    const due = start + DAY + 8 * HOUR;
    expect(findFundingGaps(times, new Date(due + 5 * 60_000))).toEqual([]);
    expect(findFundingGaps(times, new Date(due + 11 * 60_000))).toHaveLength(1);
  });
});

describe("createFundingRateSync", () => {
  const history = every(8, NOW - HOUR - 799 * DAY, NOW + 3 * DAY);

  test("downloads everything first, then only new events", async () => {
    const { sync, starts, state } = setup(history);
    const first = await sync("SOLUSDT");
    expect(first).toMatchObject({ mode: "full", gaps: [], latestIntervalHours: 8 });
    expect(first.saved).toBe(first.stored);

    state.now += 8 * HOUR;
    expect(await sync("SOLUSDT")).toMatchObject({ mode: "incremental", saved: 1, gaps: [] });
    expect(starts[0]).toBe(NOW - 800 * DAY);
    expect(starts[1]).toBeGreaterThan(NOW - DAY);
  });

  test("the daily full download fills a hole in a 4h symbol", async () => {
    const { sync, stored, state } = setup(every(4, NOW - HOUR - 30 * DAY, NOW + 3 * DAY));
    await sync("ARKUSDT");
    const hole = NOW - HOUR - 10 * DAY;
    expect(stored.delete(hole)).toBe(true);

    state.now += DAY;
    expect((await sync("ARKUSDT")).mode).toBe("full");
    expect(stored.has(hole)).toBe(true);
  });

  test("an interrupted first download is retried in full", async () => {
    const { sync, state } = setup(history);
    state.fail = true;
    await expect(sync("SOLUSDT")).rejects.toThrow("Binance unavailable");

    state.fail = false;
    expect(await sync("SOLUSDT")).toMatchObject({ mode: "full", gaps: [] });
  });

  test("a symbol without Futures funding reports nothing stored", async () => {
    const { sync } = setup([]);
    expect(await sync("NOPEUSDT")).toMatchObject({
      stored: 0,
      firstFundingTime: null,
      latestIntervalHours: null
    });
  });
});
