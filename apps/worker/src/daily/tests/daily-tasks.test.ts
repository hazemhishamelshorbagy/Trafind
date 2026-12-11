import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { Alert } from "../../observability/index.js";
import { createLogger } from "../../observability/logger.js";
import { buildCheckIn, describeWait, lastBlockEnd, readCheckInHours, type CheckInAccount } from "../check-in.js";
import type { ForwardTestProgress } from "@trafind/trading-core";
import { buildDailyReport, type ReportAccount } from "../daily-report.js";
import { createDailyTasks, readReportHour, type DailyTasksOptions } from "../daily-tasks.js";

const HOUR = 3_600_000;
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

function account(now: Date, overrides: Partial<ReportAccount> = {}): ReportAccount {
  return {
    name: "BTC Acc", status: "ACTIVE", maxDrawdownLocked: false, initialCapital: 1000, equity: 1012.5,
    equityDayAgo: 1010, assetQuantity: 0, averageEntryPrice: null, stopLossPrice: null,
    lastProcessedOpenTime: new Date(now.getTime() - HOUR), ...overrides,
  };
}

describe("buildDailyReport", () => {
  const now = at(20, 9);
  const text = (accounts: ReportAccount[], backup: Parameters<typeof buildDailyReport>[0]["backup"] = undefined) =>
    buildDailyReport({ now, reportHour: 9, accounts, backup }).message!;

  test("states equity, change, position, and total", () => {
    const message = text([
      account(now),
      account(now, { name: "SOL Acc", equity: 990, equityDayAgo: null, assetQuantity: -2.5, averageEntryPrice: 60.1, stopLossPrice: 63 }),
    ], { file: "f", bytes: 50 * 1024 ** 2, savedAt: at(20, 8) });
    expect(message).toContain("BTC Acc: 1012.50 USDT (+1.2%), 24h +2.50, no position");
    expect(message).toContain("SOL Acc: 990.00 USDT (-1.0%), short 2.5 from 60.1, stop 63");
    expect(message).toContain("Together: 2002.50 of 2000.00 USDT (+0.1%)");
    expect(message).toContain("Backup: saved (2026-12-20, 50 MB)");
  });

  test("points out locks, late accounts, and missing or old backups", () => {
    const late = account(now, { lastProcessedOpenTime: at(20, 5) });
    expect(text([late])).toContain("not up to date");
    expect(text([{ ...late, status: "PAUSED" }])).toMatch(/paused$/m);
    expect(text([account(now, { maxDrawdownLocked: true })])).toContain("locked by max drawdown");
    expect(text([], null)).toContain("none saved yet");
    expect(text([], { file: "f", bytes: 1, savedAt: at(18, 8) })).toContain("the last one is old");
  });

  test("adds forward test 1's progress, one line per idea", () => {
    const progress = (fields: Partial<ForwardTestProgress>): ForwardTestProgress => ({
      name: "Felix A", idea: "WEEKLY_LONG_SHORT", startsAt: new Date(Date.UTC(2026, 11, 14)), endsAt: new Date(Date.UTC(2027, 5, 14)),
      week: 3, ended: false, capital: 8000, profit: 120.5, long: ["A", "B", "C", "D"], short: ["E", "F", "G", "H"],
      waiting: [], skipped: [], accounts: 20, ...fields,
    });
    const message = buildDailyReport({
      now, reportHour: 9, accounts: [], backup: undefined,
      portfolios: [
        progress({}),
        progress({ name: "Felix B", idea: "NEW_LISTING_SHORT", capital: 3000, profit: -40, long: [], short: ["X", "Y"], accounts: 4, skipped: ["Z"] }),
        progress({ name: "Felix C", week: 0 }),
      ],
    }).message!;
    expect(message).toContain("Forward test 1 (progress only; the archive replay decides at the end)");
    expect(message).toContain("Felix A, week 3 of 26: +120.50 USDT (+1.5% of 8000), 4 bought, 4 sold");
    expect(message).toContain("Felix B, week 3 of 26: -40.00 USDT on 3 contracts, 2 open, 1 skipped");
    expect(message).toContain("Felix C: starts 2026-12-14 00:00 UTC");
    expect(text([])).not.toContain("Forward test");
  });

  test("stays within the chat limit with many accounts", () => {
    const many = Array.from({ length: 40 }, () =>
      account(now, { name: "N".repeat(60), assetQuantity: 123.4567, averageEntryPrice: 12345.67, stopLossPrice: 12000.12 }));
    const message = text(many);
    expect(message).toContain("and 28 more");
    expect(message.length).toBeLessThanOrEqual(1900);
  });
});

describe("createDailyTasks", () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "trafind-daily-"));
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  function setup(options: Partial<DailyTasksOptions> = {}) {
    const state = { now: at(20, 8), delivered: true, sent: [] as Alert[] };
    const create = () => createDailyTasks({
      alerter: { enabled: true, send: async (alert) => (state.sent.push(alert), state.delivered) },
      logger: createLogger({ format: "json", write: () => undefined }),
      reportHour: 9,
      isReady: () => true,
      now: () => state.now,
      statePath: join(directory, "state", "last"),
      loadAccounts: async (now) => [account(now)],
      loadPortfolios: async () => [],
      ...options,
    });
    return { state, create };
  }

  test("sends one report a day after the hour, also across restarts", async () => {
    const { state, create } = setup();
    await create()();
    expect(state.sent).toHaveLength(0);
    state.now = at(20, 14);
    await create()();
    await create()();
    expect(state.sent.map(({ key }) => key)).toEqual(["daily-report:2026-12-20"]);
    state.now = at(21, 9);
    await create()();
    expect(state.sent).toHaveLength(2);
  });

  test("tries again when the report was not delivered", async () => {
    const { state, create } = setup();
    const run = create();
    state.now = at(20, 9);
    state.delivered = false;
    await run();
    state.delivered = true;
    await run();
    await run();
    expect(state.sent).toHaveLength(2);
  });

  test("gives late accounts three checks to catch up, then reports them", async () => {
    const { state, create } = setup({ loadAccounts: async () => [account(at(20, 1))] });
    const run = create();
    state.now = at(20, 9);
    for (let i = 0; i < 3; i++) await run();
    expect(state.sent).toHaveLength(0);
    await run();
    expect(state.sent[0].message).toContain("not up to date");
  });

  test("does nothing before paper trading has run", async () => {
    const { state, create } = setup({ isReady: () => false });
    state.now = at(20, 12);
    await create()();
    expect(state.sent).toHaveLength(0);
  });

  test("a failed backup alerts once a day, retries hourly, and never stops the report", async () => {
    let attempts = 0;
    const { state, create } = setup({
      backup: { directory, pgDump: "pg_dump", databaseUrl: "x" },
      saveBackup: async () => {
        attempts++;
        throw new Error("disk full");
      },
    });
    const run = create();
    for (const time of [at(20, 9), at(20, 9, 5), at(20, 10, 5)]) {
      state.now = time;
      await run();
    }
    expect(attempts).toBe(2);
    expect(state.sent.map(({ key }) => key)).toEqual(["backup-failed:2026-12-20", "daily-report:2026-12-20"]);
  });
});

test("the report hour defaults to 9 and must be a real hour", () => {
  expect(readReportHour({})).toBe(9);
  expect(readReportHour({ DAILY_REPORT_HOUR: "0" })).toBe(0);
  expect(() => readReportHour({ DAILY_REPORT_HOUR: "24" })).toThrow();
});

describe("the traders' check-in", () => {
  const utc = (day: number, hour: number, minute = 0) => new Date(Date.UTC(2026, 11, day, hour, minute));
  const checkIn = (now: Date, overrides: Partial<CheckInAccount> = {}): CheckInAccount => ({
    ...account(now), market: "SPOT", pendingAction: null, averages: null, ...overrides,
  });

  test("reads the hours and finds the last 4h block in UTC", () => {
    expect(readCheckInHours({})).toBe(4);
    expect(readCheckInHours({ CHECK_IN_HOURS: "0" })).toBe(0);
    expect(() => readCheckInHours({ CHECK_IN_HOURS: "5" })).toThrow();
    expect(lastBlockEnd(utc(20, 15, 59), 4)).toEqual(utc(20, 12));
    expect(lastBlockEnd(utc(20, 16), 4)).toEqual(utc(20, 16));
  });

  test("says what each account waits for, from stored facts", () => {
    const now = utc(20, 16, 5);
    expect(describeWait(checkIn(now, { averages: { fast: 99, slow: 100 } })))
      .toBe("EMA 20 is 1.00% below EMA 100, trend down; waiting for a cross");
    expect(describeWait(checkIn(now, { assetQuantity: -2, averages: { fast: 98, slow: 100 } })))
      .toBe("keeps it until EMA 20 goes above EMA 100 (now 2.00% apart) or the stop is hit");
    expect(describeWait(checkIn(now, { pendingAction: "BUY" }))).toBe("buy order fills at the next hourly open");
    expect(describeWait(checkIn(now))).toBe("no signal, waiting");
    expect(describeWait(checkIn(now, { status: "PAUSED" }))).toBeNull();
    const message = buildCheckIn({
      now, blockEnd: utc(20, 16), hours: 4,
      accounts: [checkIn(now), checkIn(now, { name: "ETH", market: "USD_M_FUTURES", assetQuantity: -1 })],
    }).message!;
    expect(message).toContain("1 open position.");
    expect(message.indexOf("Theo, Spot:")).toBeLessThan(message.indexOf("BTC Acc"));
    expect(message.indexOf("Felix, Futures:")).toBeLessThan(message.indexOf("ETH: "));
    expect(message.indexOf("BTC Acc")).toBeLessThan(message.indexOf("Felix, Futures:"));
    expect(message).toContain("BTC Acc: 1012.50 USDT (+1.2%)");
    expect(message).toContain("  → no signal, waiting");
  });

  describe("scheduling", () => {
    let directory: string;
    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "trafind-check-in-"));
    });
    afterEach(() => rm(directory, { recursive: true, force: true }));

    function setup(lastProcessed: (now: Date) => Date = (now) => lastBlockEnd(now, 4)) {
      const state = { now: utc(20, 16, 5), sent: [] as Alert[] };
      const create = () => createDailyTasks({
        alerter: { enabled: true, send: async (alert) => (state.sent.push(alert), true) },
        logger: createLogger({ format: "json", write: () => undefined }),
        reportHour: 9,
        checkInHours: 4,
        isReady: () => true,
        now: () => state.now,
        statePath: join(directory, "report"),
        checkInStatePath: join(directory, "check-in"),
        loadAccounts: async () => [],
        loadPortfolios: async () => [],
        loadCheckIns: async (now) => [checkIn(now, { lastProcessedOpenTime: new Date(lastProcessed(now).getTime() - HOUR) })],
      });
      return { state, create };
    }
    const checkIns = (sent: Alert[]) => sent.filter(({ key }) => key.startsWith("check-in:")).map(({ key }) => key);

    test("sends one per block, also across restarts", async () => {
      const { state, create } = setup();
      await create()();
      await create()();
      state.now = utc(20, 17);
      await create()();
      expect(checkIns(state.sent)).toEqual([`check-in:${utc(20, 16).toISOString()}`]);
      state.now = utc(20, 20, 5);
      await create()();
      expect(checkIns(state.sent)).toHaveLength(2);
    });

    test("waits for accounts to handle the block's last candle, then sends anyway", async () => {
      const { state, create } = setup(() => utc(20, 12));
      const run = create();
      for (let i = 0; i < 3; i++) await run();
      expect(checkIns(state.sent)).toHaveLength(0);
      await run();
      expect(checkIns(state.sent)).toHaveLength(1);
    });

    test("skips a block it reaches too late, and stays off at 0", async () => {
      const late = setup();
      late.state.now = utc(20, 18, 30);
      await late.create()();
      expect(checkIns(late.state.sent)).toHaveLength(0);
      const off = createDailyTasks({
        alerter: { enabled: true, send: async () => { throw new Error("must not send"); } },
        logger: createLogger({ format: "json", write: () => undefined }),
        reportHour: 23, checkInHours: 0, isReady: () => true, now: () => utc(20, 16, 5),
        statePath: join(directory, "r"), loadAccounts: async () => [],
      });
      await off();
    });
  });
});
