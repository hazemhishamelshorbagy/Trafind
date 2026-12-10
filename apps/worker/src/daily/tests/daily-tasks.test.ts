import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { Alert } from "../../observability/index.js";
import { createLogger } from "../../observability/logger.js";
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
