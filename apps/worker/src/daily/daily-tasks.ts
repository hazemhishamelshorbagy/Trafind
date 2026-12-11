/**
 * What: Decides when the daily backup, the daily report, and Theo's check-in are due, and
 * runs them.
 * Why: The computer may be off or asleep at any time, so all are checked every few
 * minutes and caught up later. None may disturb trading.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findCandlesByTimeRange, findPaperEquityAt, listPaperAccounts, listPortfoliosWithAccounts } from "@trafind/database";
import {
  aggregateCandles,
  emaCrossStrategy,
  fromStoredInterval,
  getEmaCrossAverages,
  getRequiredHourlyCandles,
  intervalDurationMs,
  summarizeForwardTest,
  type ForwardTestProgress,
} from "@trafind/trading-core";
import type { Alerter } from "../observability/alerts.js";
import type { Logger } from "../observability/logger.js";
import { backUpDatabase, findLatestBackup, type BackupConfig, type StoredBackup } from "./database-backup.js";
import { buildCheckIn, hasCaughtUp, lastBlockEnd, type CheckInAccount } from "./check-in.js";
import { buildDailyReport, isBehind, type ReportAccount } from "./daily-report.js";
import { toLocalDate } from "./local-date.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const DEFAULT_REPORT_HOUR = 9;
/** After sleep, accounts need a few cycles to catch up. Then the report says so instead. */
const MAX_WAITS_FOR_ACCOUNTS = 3;

/** The same file from `src/daily` and from `dist/daily`. */
const REPORT_STATE_PATH = fileURLToPath(new URL("../../.state/last-daily-report", import.meta.url));
const CHECK_IN_STATE_PATH = fileURLToPath(new URL("../../.state/last-check-in", import.meta.url));

export function readReportHour(env: Readonly<Record<string, string | undefined>>): number {
  const text = env.DAILY_REPORT_HOUR?.trim();
  const hour = text ? Number(text) : DEFAULT_REPORT_HOUR;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new Error("DAILY_REPORT_HOUR must be a whole hour from 0 to 23");
  }
  return hour;
}

export interface DailyTasksOptions {
  alerter: Alerter;
  logger: Logger;
  reportHour: number;
  /** Hours between Theo's check-ins; 0 turns them off. */
  checkInHours?: number;
  backup?: BackupConfig;
  signal?: AbortSignal;
  /** False until paper trading has run once since the start. */
  isReady(): boolean;
  now?: () => Date;
  statePath?: string;
  checkInStatePath?: string;
  loadAccounts?: (now: Date) => Promise<ReportAccount[]>;
  loadCheckIns?: (now: Date) => Promise<CheckInAccount[]>;
  loadPortfolios?: (now: Date) => Promise<ForwardTestProgress[]>;
  saveBackup?: (config: BackupConfig, now: Date) => Promise<StoredBackup | undefined>;
}

type StoredAccount = Awaited<ReturnType<typeof listPaperAccounts>>[number];

async function toReportAccount(account: StoredAccount, now: Date): Promise<ReportAccount> {
  return {
    name: account.name,
    status: account.status,
    maxDrawdownLocked: account.maxDrawdownLocked,
    initialCapital: Number(account.initialCapital),
    equity: Number(account.equity),
    equityDayAgo: await findPaperEquityAt(account.id, new Date(now.getTime() - DAY_MS)),
    assetQuantity: Number(account.assetQuantity),
    averageEntryPrice: account.averageEntryPrice === null ? null : Number(account.averageEntryPrice),
    stopLossPrice: account.stopLossPrice === null ? null : Number(account.stopLossPrice),
    lastProcessedOpenTime: account.lastProcessedOpenTime,
  };
}

async function loadReportAccounts(now: Date): Promise<ReportAccount[]> {
  return Promise.all((await listPaperAccounts()).map((account) => toReportAccount(account, now)));
}

async function loadPortfolioProgress(now: Date): Promise<ForwardTestProgress[]> {
  return (await listPortfoliosWithAccounts()).map((portfolio) =>
    summarizeForwardTest(
      { name: portfolio.name, idea: portfolio.idea, startsAt: portfolio.startsAt!, capitalPerCoin: Number(portfolio.capitalPerCoin) },
      portfolio.accounts.map((account) => ({
        symbol: account.symbol,
        status: account.status,
        initialCapital: Number(account.initialCapital),
        equity: Number(account.equity),
        assetQuantity: Number(account.assetQuantity),
        pendingAction: account.pendingAction,
      })),
      now,
    ),
  );
}

/** EMA 20 and 100 on the last strategy candle the account handled, as the API shows them. */
async function loadAverages(account: StoredAccount): Promise<CheckInAccount["averages"]> {
  if (account.strategyName !== emaCrossStrategy.name || !account.lastProcessedOpenTime) {
    return null;
  }
  const interval = fromStoredInterval(account.interval);
  const duration = intervalDurationMs(interval);
  const closedAt = Math.floor((account.lastProcessedOpenTime.getTime() + HOUR_MS) / duration) * duration;
  const hours = getRequiredHourlyCandles(emaCrossStrategy, interval);
  const rows = await findCandlesByTimeRange(
    account.symbol, "H1", new Date(closedAt - hours * HOUR_MS), new Date(closedAt), account.marketType,
  );
  // A gap would give other averages than the account used.
  if (rows.length !== hours) {
    return null;
  }
  const candles = rows.map((row) => ({
    openTime: row.openTime, closeTime: row.closeTime, open: Number(row.open), high: Number(row.high),
    low: Number(row.low), close: Number(row.close), volume: Number(row.volume),
  }));
  return getEmaCrossAverages(aggregateCandles(candles, interval));
}

async function loadCheckInAccounts(now: Date): Promise<CheckInAccount[]> {
  return Promise.all(
    (await listPaperAccounts()).map(async (account) => ({
      ...(await toReportAccount(account, now)),
      market: account.marketType,
      pendingAction: account.pendingAction,
      averages: await loadAverages(account).catch(() => null),
    })),
  );
}

export function createDailyTasks({
  alerter,
  logger,
  reportHour,
  checkInHours = 0,
  backup,
  signal,
  isReady,
  now: getNow = () => new Date(),
  statePath = REPORT_STATE_PATH,
  checkInStatePath = CHECK_IN_STATE_PATH,
  loadAccounts = loadReportAccounts,
  loadCheckIns = loadCheckInAccounts,
  loadPortfolios = loadPortfolioProgress,
  saveBackup = (config, now) => backUpDatabase(config, { now, signal }),
}: DailyTasksOptions): () => Promise<void> {
  let failedBackup: { date: string; at: number } | undefined;
  let waits = 0;
  let checkInWaits = 0;

  async function runBackup(now: Date): Promise<void> {
    if (!backup || (failedBackup && now.getTime() - failedBackup.at < HOUR_MS)) {
      return;
    }
    try {
      const saved = await saveBackup(backup, now);
      failedBackup = undefined;
      if (saved) {
        logger.info("Database backup saved", { file: saved.file, bytes: saved.bytes });
      }
    } catch (error) {
      if (signal?.aborted) {
        return;
      }
      const date = toLocalDate(now);
      const isFirstToday = failedBackup?.date !== date;
      failedBackup = { date, at: now.getTime() };
      if (isFirstToday) {
        await alerter.send({
          key: `backup-failed:${date}`,
          severity: "warning",
          title: "The daily database backup failed; it is tried again every hour",
          details: { error },
        });
      } else {
        logger.warn("Database backup failed again", { error });
      }
    }
  }

  async function sendReport(now: Date): Promise<void> {
    const date = toLocalDate(now);
    if (!alerter.enabled || now.getHours() < reportHour) {
      return;
    }
    if ((await readFile(statePath, "utf8").catch(() => "")).trim() === date) {
      return;
    }
    const accounts = await loadAccounts(now);
    if (accounts.some((account) => isBehind(account, now)) && waits < MAX_WAITS_FOR_ACCOUNTS) {
      waits++;
      return;
    }

    const latest = backup && ((await findLatestBackup(backup.directory)) ?? null);
    // Not delivered, for example without internet: the next check tries again.
    // A report without the forward test is still worth sending.
    const portfolios = await loadPortfolios(now).catch((error: unknown) => {
      logger.warn("Forward-test progress left out of the daily report", { error });
      return [];
    });
    if (await alerter.send(buildDailyReport({ now, reportHour, accounts, backup: latest, portfolios }))) {
      waits = 0;
      await mkdir(dirname(statePath), { recursive: true });
      await writeFile(statePath, `${date}\n`);
    }
  }

  async function sendCheckIn(now: Date): Promise<void> {
    if (!alerter.enabled || checkInHours === 0) {
      return;
    }
    const blockEnd = lastBlockEnd(now, checkInHours);
    const stamp = blockEnd.toISOString();
    if ((await readFile(checkInStatePath, "utf8").catch(() => "")).trim() === stamp) {
      return;
    }
    // A check-in that comes a whole block late says nothing new: skip to the next one.
    if (now.getTime() - blockEnd.getTime() > (checkInHours * HOUR_MS) / 2) {
      return;
    }
    const accounts = await loadCheckIns(now);
    if (!accounts.every((account) => hasCaughtUp(account, blockEnd)) && checkInWaits < MAX_WAITS_FOR_ACCOUNTS) {
      checkInWaits++;
      return;
    }
    if (await alerter.send(buildCheckIn({ now, blockEnd, hours: checkInHours, accounts }))) {
      checkInWaits = 0;
      await mkdir(dirname(checkInStatePath), { recursive: true });
      await writeFile(checkInStatePath, `${stamp}\n`);
    }
  }

  return async () => {
    if (!isReady()) {
      return;
    }
    const now = getNow();
    await runBackup(now);
    if (!signal?.aborted) {
      await sendReport(now);
    }
    if (!signal?.aborted) {
      await sendCheckIn(now);
    }
  };
}
