import { describe, expect, test } from "vitest";
import {
  buyAsset,
  calculatePortfolioValue,
  createPortfolio,
  sellAsset,
} from "../src/backtesting/portfolio-simulator.js";
import { simulateExecution } from "../src/backtesting/execution-simulator.js";

describe("portfolio simulator", () => {
  test("buy then partial sell tracks cash, cost basis, and realized PnL", () => {
    let portfolio = createPortfolio(1000);

    // Buy 2 at 100 with 0.1% slippage and fee: costs 200.4002 all-in.
    portfolio = buyAsset(portfolio, simulateExecution("BUY", 100, 0.001, 2, 0.001), 120);
    expect(portfolio.cash).toBeCloseTo(799.5998, 10);
    expect(portfolio.assetQuantity).toBe(2);
    expect(portfolio.averageEntryPrice).toBeCloseTo(100.2001, 10);
    expect(portfolio.equity).toBeCloseTo(1039.5998, 10);
    expect(portfolio.unrealizedPnL).toBeCloseTo(39.5998, 10);

    // Sell 1 at 120: nets 119.76012 after slippage and fee.
    portfolio = sellAsset(portfolio, simulateExecution("SELL", 120, 0.001, 1, 0.001), 120);
    expect(portfolio.cash).toBeCloseTo(919.35992, 10);
    expect(portfolio.assetQuantity).toBe(1);
    expect(portfolio.averageEntryPrice).toBeCloseTo(100.2001, 10);
    expect(portfolio.realizedPnL).toBeCloseTo(19.56002, 10);

    portfolio = calculatePortfolioValue(portfolio, 120);
    expect(portfolio.equity).toBeCloseTo(1039.35992, 10);
    expect(portfolio.unrealizedPnL).toBeCloseTo(19.7999, 10);
  });

  test("selling the whole position resets the average entry price", () => {
    let portfolio = buyAsset(
      createPortfolio(1000),
      simulateExecution("BUY", 100, 0, 1, 0),
      100,
    );
    portfolio = sellAsset(portfolio, simulateExecution("SELL", 110, 0, 1, 0), 110);

    expect(portfolio.assetQuantity).toBe(0);
    expect(portfolio.averageEntryPrice).toBe(0);
    expect(portfolio.realizedPnL).toBeCloseTo(10, 10);
    expect(portfolio.equity).toBeCloseTo(1010, 10);
  });

  test("refuses to overspend cash or oversell the position", () => {
    const portfolio = createPortfolio(100);
    expect(() =>
      buyAsset(portfolio, simulateExecution("BUY", 100, 0, 2, 0), 100),
    ).toThrow("Insufficient balance");
    expect(() =>
      sellAsset(portfolio, simulateExecution("SELL", 100, 0, 1, 0), 100),
    ).toThrow("Insufficient asset quantity");
  });
});
