/**
 * What: Tests how the paper trader explains an account's last check.
 * Why: He must not say he is waiting when he holds a trade, has an order, or is behind.
 */
import { expect, test } from "vitest";
import { describeGap, explainCheck } from "../src/lib/account-check";
import type { AccountCheck, PaperAccount } from "../src/lib/types";

const NOW = Date.parse("2026-12-10T12:20:00Z");

function account(check: Partial<AccountCheck> = {}, change: object = {}): PaperAccount {
  return {
    status: "active",
    position: { hasOpenPosition: false },
    risk: { maxDrawdownLocked: false },
    lastCheck: {
      closedAt: "2026-12-10T12:00:00.000Z",
      nextAt: "2026-12-10T16:00:00.000Z",
      waitingOrder: null,
      averages: { fast: 91.9, slow: 100 },
      ...check,
    },
    ...change,
  } as PaperAccount;
}

test("names the size and side of the gap", () => {
  expect(describeGap({ fast: 91.9, slow: 100 })).toBe("8.1% below");
  expect(describeGap({ fast: 102, slow: 100 })).toBe("2.0% above");
});

test("explains why a flat account waits", () => {
  expect(explainCheck(account(), NOW)).toContain("already down");
  expect(explainCheck(account({ averages: { fast: 101, slow: 100 } }), NOW)).toContain("already up");
  expect(explainCheck(account({ averages: null }), NOW)).toBe("No signal, so I'm waiting.");
});

test("an order or an open trade is not called waiting", () => {
  expect(explainCheck(account({ waitingOrder: "sell" }), NOW)).toContain("My sell order fills");
  const holding = (direction: string) => account({}, { position: { hasOpenPosition: true, direction } });
  expect(explainCheck(holding("long"), NOW)).toContain("EMA 20 is below");
  expect(explainCheck(holding("short"), NOW)).toContain("EMA 20 is above");
});

test("says when a closed candle was not processed, after a short delay", () => {
  expect(explainCheck(account(), Date.parse("2026-12-10T16:10:00Z"))).toContain("No trade");
  expect(explainCheck(account(), Date.parse("2026-12-10T16:20:00Z"))).toContain("worker may be off");
});

test("stays silent for paused, locked, and new accounts", () => {
  expect(explainCheck(account({}, { status: "paused" }), NOW)).toBeNull();
  expect(explainCheck(account({}, { risk: { maxDrawdownLocked: true } }), NOW)).toBeNull();
  expect(explainCheck(account({}, { lastCheck: null }), NOW)).toBeNull();
});
