import assert from "node:assert/strict";
import { test } from "node:test";
import { projectPaperAccountMetrics } from "@trafind/database/paper-trading-metrics";

function accountMetrics(
  overrides: Partial<Parameters<typeof projectPaperAccountMetrics>[0]> = {},
) {
  return projectPaperAccountMetrics({
    status: "ACTIVE",
    equity: 1_000,
    peakEquity: 1_000,
    dailyStartingEquity: 1_000,
    maxDrawdownLocked: false,
    assetQuantity: 0,
    averageEntryPrice: null,
    lastMarkPrice: null,
    ...overrides,
  });
}

test("projects flat accounts without inventing position prices or PnL", () => {
  const result = accountMetrics();

  assert.equal(result.status, "active");
  assert.equal(result.unrealizedPnl, 0);
  assert.deepEqual(result.position, {
    hasOpenPosition: false,
    direction: null,
    quantity: 0,
    entryPrice: null,
    markPrice: null,
    unrealizedPnl: null,
  });
});

test("projects long position details and unrealized PnL from the worker formula", () => {
  const result = accountMetrics({
    assetQuantity: 4,
    averageEntryPrice: 100,
    lastMarkPrice: 110,
  });

  assert.equal(result.unrealizedPnl, 40);
  assert.deepEqual(result.position, {
    hasOpenPosition: true,
    direction: "long",
    quantity: 4,
    entryPrice: 100,
    markPrice: 110,
    unrealizedPnl: 40,
  });
});

test("does not substitute zero when an open position has no mark price", () => {
  const result = accountMetrics({
    assetQuantity: 4,
    averageEntryPrice: 100,
    lastMarkPrice: null,
  });

  assert.equal(result.unrealizedPnl, null);
  assert.equal(result.position.markPrice, null);
  assert.equal(result.position.unrealizedPnl, null);
});

test("reports loss and drawdown amounts and percentage-point limits", () => {
  const result = accountMetrics({
    equity: 950,
    dailyStartingEquity: 1_000,
    peakEquity: 1_200,
  });

  assert.equal(result.risk.dailyLossAmount, 50);
  assert.equal(result.risk.dailyLossPercent, 5);
  assert.equal(result.risk.dailyLossLimitPercent, 3);
  assert.equal(result.risk.currentDrawdownAmount, 250);
  assert.equal(result.risk.currentDrawdownPercent, 250 / 1_200 * 100);
  assert.equal(result.risk.maxDrawdownLimitPercent, 10);
});

test("keeps PAUSED separate from max-drawdown lock and derives only its reason", () => {
  const paused = accountMetrics({ status: "PAUSED" });
  assert.equal(paused.status, "paused");
  assert.equal(paused.risk.maxDrawdownLocked, false);
  assert.equal(paused.risk.riskLockReason, null);

  const pausedAndLocked = accountMetrics({
    status: "PAUSED",
    maxDrawdownLocked: true,
  });
  assert.equal(pausedAndLocked.status, "paused");
  assert.equal(pausedAndLocked.risk.maxDrawdownLocked, true);
  assert.equal(pausedAndLocked.risk.riskLockReason, "MAX_DRAWDOWN_LIMIT");
});

test("returns unavailable risk percentages for nonpositive persisted baselines", () => {
  const result = accountMetrics({
    dailyStartingEquity: 0,
    peakEquity: 0,
  });

  assert.equal(result.risk.dailyLossAmount, -1_000);
  assert.equal(result.risk.dailyLossPercent, null);
  assert.equal(result.risk.currentDrawdownAmount, -1_000);
  assert.equal(result.risk.currentDrawdownPercent, null);
});
