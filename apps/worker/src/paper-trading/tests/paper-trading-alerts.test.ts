import { describe, expect, test } from "vitest";
import {
  DAILY_LOSS_LIMIT_REASON,
  LIQUIDATION_REASON,
  MAX_DRAWDOWN_LIMIT_REASON,
  type PaperTradeDraft,
} from "@trafind/trading-core";
import { buildPaperRiskAlerts, type PaperAlertContext } from "../paper-trading-alerts.js";

function trade(reason: string): PaperTradeDraft {
  return {
    accountId: "acct-1",
    candleOpenTime: new Date("2026-12-09T10:00:00.000Z"),
    action: "SELL",
    executionPrice: 95.25,
    quantity: 1,
    fee: 0.1,
    fundingAmount: 0,
    realizedPnl: -30.456,
    reason,
  };
}

const context: PaperAlertContext = {
  accountId: "acct-1",
  accountName: "spot-main",
  symbol: "SOLUSDT",
  marketType: "SPOT",
  candleOpenTime: new Date("2026-12-09T10:00:00.000Z"),
  wasMaxDrawdownLocked: false,
  isMaxDrawdownLocked: false,
  equity: 969.544,
  trades: [],
};

describe("buildPaperRiskAlerts", () => {
  test("ordinary strategy trades raise nothing", () => {
    expect(buildPaperRiskAlerts({ ...context, trades: [trade("ATR stop-loss triggered")] })).toEqual([]);
  });

  test("daily loss exits warn, drawdown exits and liquidations are critical", () => {
    const alerts = buildPaperRiskAlerts({
      ...context,
      trades: [trade(DAILY_LOSS_LIMIT_REASON), trade(MAX_DRAWDOWN_LIMIT_REASON), trade(LIQUIDATION_REASON)],
    });
    expect(alerts.map((alert) => alert.severity)).toEqual(["warning", "critical", "critical"]);
    expect(alerts[0].details).toMatchObject({ account: "spot-main", realizedPnl: -30.46, equity: 969.54 });
    expect(new Set(alerts.map((alert) => alert.key)).size).toBe(3);
  });

  test("a new drawdown lock raises one alert; an existing lock does not repeat it", () => {
    const locked = buildPaperRiskAlerts({ ...context, isMaxDrawdownLocked: true });
    expect(locked).toHaveLength(1);
    expect(locked[0]).toMatchObject({ key: "paper-lock:acct-1", severity: "critical" });

    expect(
      buildPaperRiskAlerts({ ...context, wasMaxDrawdownLocked: true, isMaxDrawdownLocked: true }),
    ).toEqual([]);
  });
});
