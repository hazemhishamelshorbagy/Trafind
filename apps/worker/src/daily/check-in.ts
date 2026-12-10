/**
 * What: Theo's (Spot) and Felix's (Futures) short message every few hours: each paper
 * account's money, position, and what it waits for.
 * Why: Trades can be days apart, and alerts only come with trades, so a quiet chat did
 * not show that the accounts were checked. Kept pure: it only states stored facts.
 */
import type { Alert } from "../observability/index.js";
import { describeAccount, type ReportAccount } from "./daily-report.js";

const HOUR_MS = 3_600_000;
const DEFAULT_CHECK_IN_HOURS = 4;
/** Keeps the message under the length chats accept. */
const MAX_LISTED_ACCOUNTS = 12;

export interface CheckInAccount extends ReportAccount {
  market: "SPOT" | "USD_M_FUTURES";
  /** A filled order waiting for the next hourly open. */
  pendingAction: string | null;
  /** EMA 20 and EMA 100 on the account's own candles, for EMA-cross accounts. */
  averages: { fast: number; slow: number } | null;
}

export function readCheckInHours(env: Readonly<Record<string, string | undefined>>): number {
  const text = env.CHECK_IN_HOURS?.trim();
  const hours = text ? Number(text) : DEFAULT_CHECK_IN_HOURS;
  if (![0, 1, 2, 4, 6, 8, 12, 24].includes(hours)) {
    throw new Error("CHECK_IN_HOURS must be 0 (off), 1, 2, 4, 6, 8, 12 or 24");
  }
  return hours;
}

/** The newest block end (UTC, so 4h blocks match the 4h candles) at or before `now`. */
export function lastBlockEnd(now: Date, hours: number): Date {
  const length = hours * HOUR_MS;
  return new Date(Math.floor(now.getTime() / length) * length);
}

/** Whether the account has handled the last hourly candle of the block. */
export function hasCaughtUp(account: Pick<ReportAccount, "status" | "lastProcessedOpenTime">, blockEnd: Date): boolean {
  return (
    account.status !== "ACTIVE" ||
    account.lastProcessedOpenTime === null ||
    account.lastProcessedOpenTime.getTime() >= blockEnd.getTime() - HOUR_MS
  );
}

const percent = (value: number) => `${(Math.abs(value) * 100).toFixed(2)}%`;

/** What the account waits for, from stored facts only. */
export function describeWait(account: CheckInAccount): string | null {
  if (account.status !== "ACTIVE") {
    return null;
  }
  if (account.pendingAction) {
    return `${account.pendingAction.toLowerCase()} order fills at the next hourly open`;
  }
  if (account.maxDrawdownLocked) {
    return null;
  }
  const { averages } = account;
  if (account.assetQuantity !== 0) {
    const side = account.assetQuantity > 0 ? "below" : "above";
    return averages
      ? `keeps it until EMA 20 goes ${side} EMA 100 (now ${percent(averages.fast / averages.slow - 1)} apart) or the stop is hit`
      : "keeps it until the strategy or the stop closes it";
  }
  if (!averages) {
    return "no signal, waiting";
  }
  const below = averages.fast < averages.slow;
  return `EMA 20 is ${percent(averages.fast / averages.slow - 1)} ${below ? "below" : "above"} EMA 100, trend ${below ? "down" : "up"}; waiting for a cross`;
}

const clock = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

export function buildCheckIn({
  now,
  blockEnd,
  hours,
  accounts,
}: {
  now: Date;
  blockEnd: Date;
  hours: number;
  accounts: readonly CheckInAccount[];
}): Alert {
  const open = accounts.filter((account) => account.assetQuantity !== 0).length;
  const listed = accounts.slice(0, MAX_LISTED_ACCOUNTS);
  const hidden = accounts.length - listed.length;
  const section = (title: string, market: CheckInAccount["market"]) => {
    const mine = listed.filter((account) => account.market === market);
    return mine.length === 0
      ? []
      : [
          "",
          title,
          ...mine.flatMap((account) => {
            const wait = describeWait(account);
            return [describeAccount(account, now), ...(wait ? [`  → ${wait}`] : [])];
          }),
        ];
  };
  return {
    key: `check-in:${blockEnd.toISOString()}`,
    severity: "info",
    title: `Check-in ${clock(blockEnd)}`,
    message: [
      `🕓 ${hours}h check-in, candles to ${clock(blockEnd)} (practice money)`,
      open === 0 ? "No open positions." : `${open} open position${open === 1 ? "" : "s"}.`,
      ...section("Theo, Spot:", "SPOT"),
      ...section("Felix, Futures:", "USD_M_FUTURES"),
      ...(hidden > 0 ? [`and ${hidden} more in the office`] : []),
      ...(accounts.length === 0 ? ["No practice accounts."] : []),
      "",
      `Next check-in: after ${clock(new Date(blockEnd.getTime() + hours * HOUR_MS))}.`,
    ].join("\n"),
  };
}
