import { describe, expect, test } from "vitest";
import { createRiskManager } from "../src/backtesting/risk/risk-manager.js";

const riskManager = createRiskManager({
  riskPerTrade: 0.01,
  maxOpenPositions: 1,
  maxDailyLoss: 0.03,
  maxDrawdown: 0.1,
});

const healthy = {
  equity: 1000,
  dailyStartingEquity: 1000,
  peakEquity: 1000,
  openPositions: 0,
};

describe("risk manager", () => {
  test("sizes positions so the stop loses riskPerTrade of equity", () => {
    // 1% of 1000 = 10 at risk; 5 per unit between entry and stop.
    expect(
      riskManager.calculatePositionSize({
        equity: 1000,
        entryPrice: 100,
        stopLoss: 95,
        riskPerTrade: 0.01,
      }),
    ).toBeCloseTo(2, 10);
  });

  test("uses a cost-adjusted risk per unit when given", () => {
    const decision = riskManager.evaluateRisk(healthy, 100, 95, 6.25);
    expect(decision.quantity).toBeCloseTo(1.6, 10);
  });

  test("approves a trade when every limit is clear", () => {
    expect(riskManager.evaluateRisk(healthy, 100, 95)).toEqual({
      approved: true,
      reason: "Risk checks passed",
      quantity: 2,
      riskAmount: 10,
    });
  });

  test("rejects at the open-position limit", () => {
    const decision = riskManager.evaluateRisk({ ...healthy, openPositions: 1 }, 100, 95);
    expect(decision).toMatchObject({ approved: false, reason: "Maximum open positions reached", quantity: 0 });
  });

  test("rejects once the daily loss reaches the limit", () => {
    const decision = riskManager.evaluateRisk({ ...healthy, equity: 970 }, 100, 95);
    expect(decision).toMatchObject({ approved: false, reason: "Maximum daily loss reached" });
  });

  test("rejects once drawdown from peak reaches the limit", () => {
    const decision = riskManager.evaluateRisk(
      { ...healthy, equity: 900, dailyStartingEquity: 900 },
      100,
      95,
    );
    expect(decision).toMatchObject({ approved: false, reason: "Maximum drawdown reached" });
  });

  test("rejects invalid configuration and stops at or above entry", () => {
    expect(() =>
      createRiskManager({ riskPerTrade: 0, maxOpenPositions: 1, maxDailyLoss: 0.03, maxDrawdown: 0.1 }),
    ).toThrow("Invalid risk configuration");
    expect(() => riskManager.evaluateRisk(healthy, 100, 100)).toThrow("Invalid position size input");
  });
});
