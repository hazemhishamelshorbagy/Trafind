import { describe, expect, test } from "vitest";
import {
  DAILY_LOSS_LIMIT_REASON,
  LIQUIDATION_REASON,
  MAX_DRAWDOWN_LIMIT_REASON,
  type PaperTradeDraft,
} from "@trafind/trading-core";
import { buildPaperAlerts, type PaperAlertContext } from "../paper-trading-alerts.js";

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
  quantityBefore: 1,
  stopLossPrice: null,
  positionProfit: null,
  trades: [],
};

describe("buildPaperAlerts", () => {
  test("quiet candles and funding raise nothing", () => {
    expect(buildPaperAlerts(context)).toEqual([]);
    expect(buildPaperAlerts({ ...context, trades: [{ ...trade("Funding"), action: "FUNDING" }] })).toEqual([]);
  });

  test("opening a position reports its direction and stop", () => {
    const open = (action: "BUY" | "SELL") =>
      buildPaperAlerts({
        ...context,
        quantityBefore: 0,
        stopLossPrice: 90,
        trades: [{ ...trade("EMA 20 crossed"), action }],
      });
    expect(open("BUY")).toHaveLength(1);
    expect(open("BUY")[0]).toMatchObject({
      severity: "info",
      title: "Paper account spot-main opened a long (expects a rise)",
      details: { price: 95.25, quantity: 1, stopLoss: 90, reason: "EMA 20 crossed" },
    });
    expect(open("SELL")[0].title).toContain("opened a short (expects a fall)");
  });

  test("closing a long or a short reports the profit of the whole position", () => {
    for (const [quantityBefore, action] of [[1, "SELL"], [-1, "BUY"]] as const) {
      const [alert, ...rest] = buildPaperAlerts({
        ...context,
        quantityBefore,
        positionProfit: 12.345,
        trades: [{ ...trade("Funding"), action: "FUNDING" }, { ...trade("ATR stop-loss triggered"), action }],
      });
      expect(rest).toEqual([]);
      expect(alert).toMatchObject({
        severity: "info",
        title: "Paper account spot-main position closed",
        details: { profit: 12.35, reason: "ATR stop-loss triggered" },
      });
    }
  });

  test("a position opened and stopped on one candle raises two different alerts", () => {
    const alerts = buildPaperAlerts({
      ...context,
      quantityBefore: 0,
      trades: [{ ...trade("Entry"), action: "BUY" }, trade("ATR stop-loss triggered")],
    });
    expect(alerts.map(({ title }) => title)).toEqual([
      "Paper account spot-main opened a long (expects a rise)",
      "Paper account spot-main position closed",
    ]);
    expect(new Set(alerts.map(({ key }) => key)).size).toBe(2);
  });

  test("daily loss exits warn, drawdown exits and liquidations are critical", () => {
    const severities = [DAILY_LOSS_LIMIT_REASON, MAX_DRAWDOWN_LIMIT_REASON, LIQUIDATION_REASON].map(
      (reason) => {
        const alerts = buildPaperAlerts({ ...context, positionProfit: -30.456, trades: [trade(reason)] });
        expect(alerts).toHaveLength(1);
        expect(alerts[0].details).toMatchObject({ account: "spot-main", profit: -30.46, equity: 969.54 });
        return alerts[0].severity;
      },
    );
    expect(severities).toEqual(["warning", "critical", "critical"]);
  });

  test("a new drawdown lock raises one alert; an existing lock does not repeat it", () => {
    const locked = buildPaperAlerts({ ...context, isMaxDrawdownLocked: true });
    expect(locked).toHaveLength(1);
    expect(locked[0]).toMatchObject({ key: "paper-lock:acct-1", severity: "critical" });

    expect(
      buildPaperAlerts({ ...context, wasMaxDrawdownLocked: true, isMaxDrawdownLocked: true }),
    ).toEqual([]);
  });
});
