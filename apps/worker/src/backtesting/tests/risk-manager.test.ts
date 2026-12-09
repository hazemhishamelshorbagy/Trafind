import { describe, it, expect } from "vitest";
import { createRiskManager } from "../risk/risk-manager.js";

const config = {
  riskPerTrade: 0.01,
  maxOpenPositions: 1,
  maxDailyLoss: 0.03,
  maxDrawdown: 0.10,
};

describe("createRiskManager.calculatePositionSize", () => {
  it("computes quantity from risk amount and risk per unit", () => {
    const rm = createRiskManager(config);
    const quantity = rm.calculatePositionSize({
      equity: 1000,
      entryPrice: 100,
      stopLoss: 95,
      riskPerTrade: 0.01,
    });
    expect(quantity).toBe(1000 * 0.01 / (100 - 95));
  });

  it("throws when stop >= entry", () => {
    const rm = createRiskManager(config);
    expect(() =>
      rm.calculatePositionSize({
        equity: 1000,
        entryPrice: 100,
        stopLoss: 100,
        riskPerTrade: 0.01,
      })
    ).toThrow("Invalid position size input");
  });

  it("throws when stop > entry", () => {
    const rm = createRiskManager(config);
    expect(() =>
      rm.calculatePositionSize({
        equity: 1000,
        entryPrice: 100,
        stopLoss: 105,
        riskPerTrade: 0.01,
      })
    ).toThrow("Invalid position size input");
  });
});

describe("createRiskManager.evaluateRisk", () => {
  it("approves a valid trade", () => {
    const rm = createRiskManager(config);
    const decision = rm.evaluateRisk(
      { equity: 1000, dailyStartingEquity: 1000, peakEquity: 1000, openPositions: 0 },
      100,
      95
    );
    expect(decision.approved).toBe(true);
    expect(decision.quantity).toBeGreaterThan(0);
  });

  it("rejects when max open positions reached", () => {
    const rm = createRiskManager(config);
    const decision = rm.evaluateRisk(
      { equity: 1000, dailyStartingEquity: 1000, peakEquity: 1000, openPositions: 1 },
      100,
      95
    );
    expect(decision.approved).toBe(false);
    expect(decision.reason).toBe("Maximum open positions reached");
  });

  it("rejects when max daily loss reached", () => {
    const rm = createRiskManager(config);
    const decision = rm.evaluateRisk(
      { equity: 970, dailyStartingEquity: 1000, peakEquity: 1000, openPositions: 0 },
      100,
      95
    );
    expect(decision.approved).toBe(false);
    expect(decision.reason).toBe("Maximum daily loss reached");
  });

  it("rejects when max drawdown reached", () => {
    const rm = createRiskManager(config);
    const decision = rm.evaluateRisk(
      { equity: 900, dailyStartingEquity: 900, peakEquity: 1000, openPositions: 0 },
      100,
      95
    );
    expect(decision.approved).toBe(false);
    expect(decision.reason).toBe("Maximum drawdown reached");
  });
});