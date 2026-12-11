/**
 * What: Writes the daily message about every paper account and the last backup.
 * Why: Trades can be days apart, so silence alone does not show that Trafind is
 * running. A message at a known time does. Kept pure: it only states stored facts.
 */
import type { ForwardTestProgress } from "@trafind/trading-core";
import type { Alert } from "../observability/index.js";
import { toLocalDate } from "./local-date.js";
import type { StoredBackup } from "./database-backup.js";

const HOUR_MS = 3_600_000;
/** An hourly candle is handled within minutes of its close. */
const MAX_CANDLE_AGE_MS = 2.5 * HOUR_MS;
const MAX_BACKUP_AGE_MS = 36 * HOUR_MS;
/** Keeps the message under the length chats accept. */
const MAX_LISTED_ACCOUNTS = 12;

export interface ReportAccount {
  name: string;
  status: string;
  maxDrawdownLocked: boolean;
  initialCapital: number;
  equity: number;
  /** Null when the account is younger than a day. */
  equityDayAgo: number | null;
  assetQuantity: number;
  averageEntryPrice: number | null;
  stopLossPrice: number | null;
  lastProcessedOpenTime: Date | null;
}

export interface DailyReportInput {
  now: Date;
  reportHour: number;
  accounts: readonly ReportAccount[];
  /** Undefined when backups are off, null when there is none yet. */
  backup: StoredBackup | null | undefined;
  /** Forward-test portfolios, shown apart from the accounts people opened. */
  portfolios?: readonly ForwardTestProgress[];
}

const price = (value: number) => String(Number(value.toPrecision(7)));
const signed = (value: number, digits: number) => {
  const text = value.toFixed(digits);
  return Number(text) > 0 ? `+${text}` : Number(text) === 0 ? (0).toFixed(digits) : text;
};

/** An active account whose newest handled candle is too old. */
export function isBehind(account: Pick<ReportAccount, "status" | "lastProcessedOpenTime">, now: Date): boolean {
  return (
    account.status === "ACTIVE" &&
    account.lastProcessedOpenTime !== null &&
    now.getTime() - account.lastProcessedOpenTime.getTime() > MAX_CANDLE_AGE_MS
  );
}

export function describeAccount(account: ReportAccount, now: Date): string {
  const { equity, initialCapital, equityDayAgo, assetQuantity } = account;
  const position =
    assetQuantity === 0
      ? "no position"
      : `${assetQuantity > 0 ? "long" : "short"} ${price(Math.abs(assetQuantity))}` +
        (account.averageEntryPrice === null ? "" : ` from ${price(account.averageEntryPrice)}`) +
        (account.stopLossPrice === null ? "" : `, stop ${price(account.stopLossPrice)}`);
  const notes = [
    ...(account.status === "ACTIVE" ? [] : [account.status.toLowerCase()]),
    ...(account.maxDrawdownLocked ? ["locked by max drawdown"] : []),
    ...(isBehind(account, now) ? ["⚠️ not up to date"] : []),
  ];
  return [
    `${account.name}: ${equity.toFixed(2)} USDT (${signed((equity / initialCapital - 1) * 100, 1)}%)`,
    ...(equityDayAgo === null ? [] : [`24h ${signed(equity - equityDayAgo, 2)}`]),
    position,
    ...notes,
  ].join(", ");
}

/** One line per portfolio: stored progress, which never decides. */
export function describePortfolio(portfolio: ForwardTestProgress): string {
  if (portfolio.week === 0) {
    return `${portfolio.name}: starts ${portfolio.startsAt.toISOString().slice(0, 10)} 00:00 UTC`;
  }
  const when = portfolio.ended ? "finished" : `week ${portfolio.week} of 26`;
  if (portfolio.idea === "NEW_LISTING_SHORT") {
    const sold = portfolio.accounts - portfolio.skipped.length;
    return sold === 0
      ? `${portfolio.name}, ${when}: no new contract sold yet`
      : `${portfolio.name}, ${when}: ${signed(portfolio.profit, 2)} USDT on ${sold} contracts, ${portfolio.short.length} open` +
          (portfolio.skipped.length ? `, ${portfolio.skipped.length} skipped` : "");
  }
  return (
    `${portfolio.name}, ${when}: ${signed(portfolio.profit, 2)} USDT (${signed((portfolio.profit / portfolio.capital) * 100, 1)}% of ${portfolio.capital}), ` +
    `${portfolio.long.length} bought, ${portfolio.short.length} sold`
  );
}

function describeBackup(backup: StoredBackup | null | undefined, now: Date): string {
  if (backup === undefined) {
    return "Backup: turned off";
  }
  if (backup === null) {
    return "Backup: ⚠️ none saved yet";
  }
  const old = now.getTime() - backup.savedAt.getTime() > MAX_BACKUP_AGE_MS;
  return `Backup: ${old ? "⚠️ the last one is old" : "saved"} (${toLocalDate(backup.savedAt)}, ${(backup.bytes / 1024 ** 2).toFixed(0)} MB)`;
}

export function buildDailyReport({ now, reportHour, accounts, backup, portfolios }: DailyReportInput): Alert {
  const equity = accounts.reduce((sum, account) => sum + account.equity, 0);
  const capital = accounts.reduce((sum, account) => sum + account.initialCapital, 0);
  const hidden = accounts.length - MAX_LISTED_ACCOUNTS;
  const date = toLocalDate(now);
  return {
    key: `daily-report:${date}`,
    severity: "info",
    title: `Daily report ${date}`,
    message: [
      `📊 Trafind daily report, ${date} (practice money)`,
      "",
      ...accounts.slice(0, MAX_LISTED_ACCOUNTS).map((account) => describeAccount(account, now)),
      ...(hidden > 0 ? [`and ${hidden} more in the office`] : []),
      ...(accounts.length === 0
        ? ["No practice accounts."]
        : ["", `Together: ${equity.toFixed(2)} of ${capital.toFixed(2)} USDT (${signed((equity / capital - 1) * 100, 1)}%)`]),
      ...(portfolios?.length
        ? ["", "🧪 Forward test 1 (progress only; the archive replay decides at the end)", ...portfolios.map(describePortfolio), ""]
        : []),
      describeBackup(backup, now),
      "",
      `Next report: tomorrow after ${String(reportHour).padStart(2, "0")}:00. If it doesn't come, check that Trafind is running.`,
    ].join("\n"),
  };
}
