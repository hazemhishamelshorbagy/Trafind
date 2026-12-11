/**
 * What: Tests the progress summary of a forward-test portfolio that Felix's room and the daily
 * report show.
 * Why: It must state stored facts: the right week, capital, profit and coins on each side.
 */
import { describe, expect, test } from "vitest";
import { summarizeForwardTest, type ProgressAccount } from "../src/paper/forward-test-progress.js";

const DAY = 86_400_000;
const MONDAY = new Date(Date.UTC(2026, 11, 14));
const account = (symbol: string, fields: Partial<ProgressAccount> = {}): ProgressAccount => ({
  symbol, status: "ACTIVE", initialCapital: 1000, equity: 1000, assetQuantity: 0, pendingAction: null, ...fields,
});

describe("forward-test progress", () => {
  const weekly = { name: "Felix A", idea: "WEEKLY_LONG_SHORT" as const, startsAt: MONDAY, capitalPerCoin: 1000 };

  test("counts weeks from the start and stops at 26", () => {
    expect(summarizeForwardTest(weekly, [], new Date(MONDAY.getTime() - 1)).week).toBe(0);
    expect(summarizeForwardTest(weekly, [], MONDAY).week).toBe(1);
    expect(summarizeForwardTest(weekly, [], new Date(MONDAY.getTime() + 7 * DAY)).week).toBe(2);
    const after = summarizeForwardTest(weekly, [], new Date(MONDAY.getTime() + 200 * DAY));
    expect(after).toMatchObject({ week: 26, ended: true, endsAt: new Date(MONDAY.getTime() + 182 * DAY) });
  });

  test("idea A: 8,000 of capital, profit of every account, coins by side", () => {
    const progress = summarizeForwardTest(
      weekly,
      [
        account("BTCUSDT", { equity: 1030, assetQuantity: 0.01 }),
        account("ETHUSDT", { equity: 980, assetQuantity: -0.5 }),
        account("SOLUSDT", { equity: 1005, pendingAction: "BUY" }),
      ],
      new Date(MONDAY.getTime() + DAY),
    );
    expect(progress).toMatchObject({ capital: 8000, long: ["BTCUSDT"], short: ["ETHUSDT"], waiting: ["SOLUSDT"], accounts: 3 });
    expect(progress.profit).toBeCloseTo(15);
  });

  test("idea B: capital of the contracts it sold; a skipped one is left out", () => {
    const progress = summarizeForwardTest(
      { ...weekly, name: "Felix B", idea: "NEW_LISTING_SHORT" },
      [account("NEWUSDT", { equity: 1200, assetQuantity: -3 }), account("LATEUSDT", { status: "PAUSED" })],
      new Date(MONDAY.getTime() + DAY),
    );
    expect(progress).toMatchObject({ capital: 1000, profit: 200, short: ["NEWUSDT"], skipped: ["LATEUSDT"] });
  });
});
