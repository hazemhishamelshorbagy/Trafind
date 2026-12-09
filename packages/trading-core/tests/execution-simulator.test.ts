import { describe, expect, test } from "vitest";
import { simulateExecution } from "../src/backtesting/execution-simulator.js";

describe("simulateExecution", () => {
  test("BUY fills above the expected price and pays value plus fee", () => {
    const result = simulateExecution("BUY", 100, 0.001, 2, 0.001);

    expect(result.executionPrice).toBeCloseTo(100.1, 10);
    expect(result.slippage).toBeCloseTo(0.1, 10);
    expect(result.totalValue).toBeCloseTo(200.2, 10);
    expect(result.fee).toBeCloseTo(0.2002, 10);
    expect(result.netCashFlow).toBeCloseTo(-200.4002, 10);
  });

  test("SELL fills below the expected price and receives value minus fee", () => {
    const result = simulateExecution("SELL", 100, 0.001, 5, 0.001);

    expect(result.executionPrice).toBeCloseTo(99.9, 10);
    expect(result.totalValue).toBeCloseTo(499.5, 10);
    expect(result.fee).toBeCloseTo(0.4995, 10);
    expect(result.netCashFlow).toBeCloseTo(499.0005, 10);
  });

  test("rejects invalid fee, quantity, price, and slippage", () => {
    expect(() => simulateExecution("BUY", 100, 0.001, 1, 1)).toThrow("Invalid fee rate");
    expect(() => simulateExecution("BUY", 100, 0.001, 0, 0.001)).toThrow("Invalid quantity");
    expect(() => simulateExecution("BUY", 0, 0.001, 1, 0.001)).toThrow("Invalid execution values");
    expect(() => simulateExecution("BUY", 100, -0.1, 1, 0.001)).toThrow("Invalid execution values");
  });
});
