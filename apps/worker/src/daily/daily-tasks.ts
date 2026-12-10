/**
 * What: Decides when the daily backup and report are due, and runs them.
 * Why: The computer may be off or asleep at any time, so both are checked every few
 * minutes and caught up later the same day. Neither may disturb trading.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findPaperEquityAt, listPaperAccounts } from "@trafind/database";
import type { Alerter } from "../observability/alerts.js";
import type { Logger } from "../observability/logger.js";
import { backUpDatabase, findLatestBackup, type BackupConfig, type StoredBackup } from "./database-backup.js";
import { buildDailyReport, isBehind, type ReportAccount } from "./daily-report.js";
import { toLocalDate } from "./local-date.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const DEFAULT_REPORT_HOUR = 9;
/** After sleep, accounts need a few cycles to catch up. Then the report says so instead. */
const MAX_WAITS_FOR_ACCOUNTS = 3;

/** The same file from `src/daily` and from `dist/daily`. */
const REPORT_STATE_PATH = fileURLToPath(new URL("../../.state/last-daily-report", import.meta.url));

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
  backup?: BackupConfig;
  signal?: AbortSignal;
  /** False until paper trading has run once since the start. */
  isReady(): boolean;
  now?: () => Date;
  statePath?: string;
  loadAccounts?: (now: Date) => Promise<ReportAccount[]>;
  saveBackup?: (config: BackupConfig, now: Date) => Promise<StoredBackup | undefined>;
}

async function loadReportAccounts(now: Date): Promise<ReportAccount[]> {
  const accounts = await listPaperAccounts();
  return Promise.all(
    accounts.map(async (account) => ({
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
    })),
  );
}

export function createDailyTasks({
  alerter,
  logger,
  reportHour,
  backup,
  signal,
  isReady,
  now: getNow = () => new Date(),
  statePath = REPORT_STATE_PATH,
  loadAccounts = loadReportAccounts,
  saveBackup = (config, now) => backUpDatabase(config, { now, signal }),
}: DailyTasksOptions): () => Promise<void> {
  let failedBackup: { date: string; at: number } | undefined;
  let waits = 0;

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
    if (await alerter.send(buildDailyReport({ now, reportHour, accounts, backup: latest }))) {
      waits = 0;
      await mkdir(dirname(statePath), { recursive: true });
      await writeFile(statePath, `${date}\n`);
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
  };
}
