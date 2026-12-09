/**
 * What: Turns a committed paper-trading candle into risk alerts.
 * Why: Risk-limit exits, liquidations, and drawdown locks need a human's
 * attention. Kept pure so the rules are testable without a database.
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

export function buildPaperRiskAlerts(context: PaperAlertContext): Alert[] {
  const base = {
    account: context.accountName,
    symbol: context.symbol,
    market: context.marketType,
    candle: context.candleOpenTime.toISOString(),
    equity: Number(context.equity.toFixed(2)),
  };
  const alerts: Alert[] = [];

  for (const trade of context.trades) {
    const rule = TRADE_ALERTS[trade.reason];
    if (!rule) {
      continue;
    }
    alerts.push({
      key: `paper-risk:${context.accountId}:${trade.reason}:${context.candleOpenTime.toISOString()}`,
      severity: rule.severity,
      title: `Paper account ${context.accountName} position ${rule.title}`,
      details: {
        ...base,
        exitPrice: trade.executionPrice,
        realizedPnl: Number(trade.realizedPnl.toFixed(2)),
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
