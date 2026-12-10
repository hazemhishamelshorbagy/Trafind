/**
 * What: Turns a committed paper-trading candle into alerts.
 * Why: People want to hear about every opened and closed position, and risk-limit
 * exits, liquidations, and drawdown locks need their attention. Kept pure so the
 * rules are testable without a database.
 */
import {
  DAILY_LOSS_LIMIT_REASON,
  LIQUIDATION_REASON,
  MAX_DRAWDOWN_LIMIT_REASON,
  type PaperTradeDraft,
} from "@trafind/trading-core";
import type { Alert } from "../observability/index.js";

export interface PaperAlertContext {
  accountId: string;
  accountName: string;
  symbol: string;
  marketType: string;
  candleOpenTime: Date;
  wasMaxDrawdownLocked: boolean;
  isMaxDrawdownLocked: boolean;
  equity: number;
  /** Signed position before this candle; negative while short. */
  quantityBefore: number;
  /** Stop of the position held after this candle, or null. */
  stopLossPrice: number | null;
  /** Profit of the position closed on this candle after all fees and funding, if known. */
  positionProfit: number | null;
  trades: readonly PaperTradeDraft[];
}

const TRADE_ALERTS: Record<string, { title: string; severity: Alert["severity"] }> = {
  [DAILY_LOSS_LIMIT_REASON]: {
    title: "closed by the daily loss limit",
    severity: "warning",
  },
  [MAX_DRAWDOWN_LIMIT_REASON]: {
    title: "closed by the max drawdown limit",
    severity: "critical",
  },
  [LIQUIDATION_REASON]: {
    title: "was liquidated (estimated)",
    severity: "critical",
  },
};

/** The fill that closes a position held before or opened on this candle, if any. */
export function findClosingTrade(
  quantityBefore: number,
  trades: readonly PaperTradeDraft[],
): PaperTradeDraft | undefined {
  const fills = trades.filter(({ action }) => action !== "FUNDING");
  return fills[quantityBefore === 0 ? 1 : 0];
}

export function buildPaperAlerts(context: PaperAlertContext): Alert[] {
  const base = {
    account: context.accountName,
    symbol: context.symbol,
    market: context.marketType,
    candle: context.candleOpenTime.toISOString(),
    equity: Number(context.equity.toFixed(2)),
  };
  const alerts: Alert[] = [];

  const closingTrade = findClosingTrade(context.quantityBefore, context.trades);

  for (const trade of context.trades) {
    if (trade.action === "FUNDING") {
      continue;
    }
    const key = `paper-trade:${context.accountId}:${trade.action}:${context.candleOpenTime.toISOString()}`;
    const fill = { price: Number(trade.executionPrice.toPrecision(7)), quantity: trade.quantity };

    if (trade !== closingTrade) {
      alerts.push({
        key,
        severity: "info",
        title: `Paper account ${context.accountName} opened a ${trade.action === "BUY" ? "long (expects a rise)" : "short (expects a fall)"}`,
        details: {
          ...base,
          ...fill,
          ...(context.stopLossPrice === null ? {} : { stopLoss: Number(context.stopLossPrice.toPrecision(7)) }),
          reason: trade.reason,
        },
      });
      continue;
    }

    const rule = TRADE_ALERTS[trade.reason];
    alerts.push({
      key,
      severity: rule?.severity ?? "info",
      title: `Paper account ${context.accountName} position ${rule?.title ?? "closed"}`,
      details: {
        ...base,
        ...fill,
        ...(context.positionProfit === null ? {} : { profit: Number(context.positionProfit.toFixed(2)) }),
        reason: trade.reason,
      },
    });
  }

  if (!context.wasMaxDrawdownLocked && context.isMaxDrawdownLocked) {
    alerts.push({
      key: `paper-lock:${context.accountId}`,
      severity: "critical",
      title: `Paper account ${context.accountName} is locked after hitting max drawdown; re-arm it to resume`,
      details: base,
    });
  }

  return alerts;
}
