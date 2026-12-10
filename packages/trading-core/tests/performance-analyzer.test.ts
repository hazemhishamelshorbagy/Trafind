import { describe, expect, test } from "vitest";
import { analyzePerformance } from "../src/backtesting/performance-analyzer.js";
import type { ClosedTrade } from "../src/backtesting/performance.types.js";

function trade(pnl: number, day: number): ClosedTrade {
  return {
    side: "LONG",
    funding: 0,
    entryPrice: 100,
    exitPrice: 100 + pnl,
    quantity: 1,
    pnl,
    entryTime: new Date(Date.UTC(2026, 0, day)),
    exitTime: new Date(Date.UTC(2026, 0, day + 1)),
    exitReason: "STRATEGY_EXIT",
  };
}

describe("analyzePerformance", () => {
  test("summarizes wins, losses, return, profit factor, and drawdown", () => {
    const report = analyzePerformance({
      initialCapital: 1000,
      finalEquity: 1100,
      trades: [trade(20, 1), trade(-10, 3), trade(20, 5)],
      equityCurve: [
        { time: new Date("2026-01-01"), equity: 1000 },
        { time: new Date("2026-01-02"), equity: 1020 },
        { time: new Date("2026-01-03"), equity: 1010 },
        { time: new Date("2026-01-04"), equity: 1050 },
        { time: new Date("2026-01-05"), equity: 1100 },
      ],
    });

    expect(report.totalTrades).toBe(3);
    expect(report.winningTrades).toBe(2);
    expect(report.losingTrades).toBe(1);
    expect(report.winRate).toBeCloseTo(200 / 3, 10);
    expect(report.netProfit).toBe(100);
    expect(report.totalReturn).toBeCloseTo(10, 10);
    expect(report.profitFactor).toBeCloseTo(4, 10);
    expect(report.maxDrawdown).toBeCloseTo((10 / 1020) * 100, 10);
  });

  test("profit factor is null with no losses and 0 with no trades", () => {
    const base = {
      initialCapital: 1000,
      equityCurve: [{ time: new Date("2026-01-01"), equity: 1000 }],
    };

    expect(
      analyzePerformance({ ...base, finalEquity: 1010, trades: [trade(10, 1)] })
        .profitFactor,
    ).toBeNull();
    expect(
      analyzePerformance({ ...base, finalEquity: 1000, trades: [] }).profitFactor,
    ).toBe(0);
  });

  test("rejects invalid capital and equity points", () => {
    expect(() =>
      analyzePerformance({ initialCapital: 0, finalEquity: 0, trades: [], equityCurve: [] }),
    ).toThrow("Invalid performance input");
    expect(() =>
      analyzePerformance({
        initialCapital: 1000,
        finalEquity: 1000,
        trades: [],
        equityCurve: [{ time: new Date(), equity: Number.NaN }],
      }),
    ).toThrow("Invalid equity curve");
  });
});
