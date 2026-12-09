import { describe, it, expect } from "vitest";
import { simulateExecution } from "../execution-simulator.js";

describe("simulateExecution", () => {
  it("applies slippage and fee on BUY", () => {
    const result = simulateExecution("BUY", 100, 0.001, 5, 0.001);
    expect(result.executionPrice).toBe(100 * (1 + 0.001));
    expect(result.slippage).toBeCloseTo(0.1);
    expect(result.totalValue).toBe(result.executionPrice * 5);
    expect(result.fee).toBe(result.totalValue * 0.001);
    expect(result.netCashFlow).toBeCloseTo(-(result.totalValue + result.fee));
  });

  it("applies slippage and fee on SELL", () => {
    const result = simulateExecution("SELL", 100, 0.001, 5, 0.001);
    expect(result.executionPrice).toBe(100 * (1 - 0.001));
    expect(result.slippage).toBeCloseTo(0.1);
    expect(result.totalValue).toBe(result.executionPrice * 5);
    expect(result.fee).toBe(result.totalValue * 0.001);
    expect(result.netCashFlow).toBe(result.totalValue - result.fee);
  });

  it("rejects invalid fee rate", () => {
    expect(() => simulateExecution("BUY", 100, 0.001, 5, 1.5)).toThrow();
  });

  it("rejects invalid quantity", () => {
    expect(() => simulateExecution("BUY", 100, 0.001, 0, 0.001)).toThrow();
  });
});