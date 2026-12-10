/**
 * What: Says which strategy candle a paper account has seen last, and its averages then.
 * Why: "Waiting" is easier to trust when the reason is visible. It only reads, and uses
 * the strategy's own history window, so the averages are the ones the account used.
 */
import { findCandlesByTimeRange, type listPaperAccounts } from "@trafind/database";
import {
  aggregateCandles,
  emaCrossStrategy,
  fromStoredInterval,
  getEmaCrossAverages,
  getRequiredHourlyCandles,
  intervalDurationMs,
  type CandleIntervalName
} from "@trafind/trading-core";

const HOUR_MS = intervalDurationMs("1h");

type Account = Pick<
  Awaited<ReturnType<typeof listPaperAccounts>>[number],
  "symbol" | "marketType" | "interval" | "strategyName" | "lastProcessedOpenTime" | "pendingAction"
>;

/** When the last strategy candle that the account has processed closed, and when the next one does. */
export function getCheckTimes(lastProcessedOpenTime: Date, interval: CandleIntervalName) {
  const duration = intervalDurationMs(interval);
  const processedUntil = lastProcessedOpenTime.getTime() + HOUR_MS;
  const closedAt = Math.floor(processedUntil / duration) * duration;
  return { closedAt: new Date(closedAt), nextAt: new Date(closedAt + duration) };
}

async function loadAverages({ symbol, marketType }: Account, interval: CandleIntervalName, closedAt: Date) {
  const hours = getRequiredHourlyCandles(emaCrossStrategy, interval);
  const rows = await findCandlesByTimeRange(
    symbol,
    "H1",
    new Date(closedAt.getTime() - hours * HOUR_MS),
    closedAt,
    marketType
  );
  const candles = aggregateCandles(
    rows.map((row) => ({
      openTime: row.openTime,
      closeTime: row.closeTime,
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.volume)
    })),
    interval
  );
  // A gap would give other averages than the account used.
  return rows.length === hours ? getEmaCrossAverages(candles) : null;
}

export async function loadAccountCheck(account: Account) {
  if (!account.lastProcessedOpenTime) {
    return null;
  }
  const interval = fromStoredInterval(account.interval);
  const { closedAt, nextAt } = getCheckTimes(account.lastProcessedOpenTime, interval);
  return {
    closedAt: closedAt.toISOString(),
    nextAt: nextAt.toISOString(),
    /** An order that fills at the next hourly open. */
    waitingOrder: account.pendingAction?.toLowerCase() ?? null,
    averages:
      account.strategyName === emaCrossStrategy.name
        ? await loadAverages(account, interval, closedAt)
        : null
  };
}
