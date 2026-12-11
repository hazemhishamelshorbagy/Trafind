/**
 * What: Summarizes a forward-test portfolio from its stored accounts: the week of the test, the
 * value against its capital, and which coins are bought, sold, waiting, or skipped.
 * Why: Felix's room and the daily Telegram report show the same progress. It is never used to
 * decide: the archive replay at double costs decides (docs/strategy-research.md, forward test 1).
 */
import { WEEKLY_LONG_SHORT } from "../strategies/weekly-long-short.strategy.js";
import { FORWARD_TEST, getForwardTestEnd } from "./forward-test.js";

const WEEK_MS = 7 * 24 * 3_600_000;

export interface ProgressAccount {
  symbol: string;
  status: string;
  initialCapital: number;
  equity: number;
  assetQuantity: number;
  pendingAction: string | null;
}

export interface ForwardTestProgress {
  name: string;
  idea: "WEEKLY_LONG_SHORT" | "NEW_LISTING_SHORT";
  startsAt: Date;
  endsAt: Date;
  /** 0 before the start, then 1 to 26; 26 after the end. */
  week: number;
  ended: boolean;
  /** Idea A: 8 places of 1,000. Idea B: 1,000 for each contract it sold. */
  capital: number;
  profit: number;
  long: string[];
  short: string[];
  /** An order decided and filled at the next hour's open. */
  waiting: string[];
  /** Idea B contracts skipped while 20 were open. */
  skipped: string[];
  accounts: number;
}

export function summarizeForwardTest(
  portfolio: { name: string; idea: ForwardTestProgress["idea"]; startsAt: Date; capitalPerCoin: number },
  accounts: readonly ProgressAccount[],
  now: Date,
): ForwardTestProgress {
  const endsAt = getForwardTestEnd(portfolio.startsAt);
  const elapsed = now.getTime() - portfolio.startsAt.getTime();
  const week = elapsed < 0 ? 0 : Math.min(FORWARD_TEST.weeks, Math.floor(elapsed / WEEK_MS) + 1);
  const listing = portfolio.idea === "NEW_LISTING_SHORT";
  // The runner pauses a skipped contract's account before it ever trades.
  const skipped = listing
    ? accounts.filter(({ status, assetQuantity, equity, initialCapital }) => status === "PAUSED" && assetQuantity === 0 && equity === initialCapital)
    : [];
  const traded = accounts.filter((account) => !skipped.includes(account));
  const sorted = (side: (account: ProgressAccount) => boolean) => traded.filter(side).map(({ symbol }) => symbol).sort();
  return {
    name: portfolio.name,
    idea: portfolio.idea,
    startsAt: portfolio.startsAt,
    endsAt,
    week,
    ended: now >= endsAt,
    capital: listing ? traded.length * portfolio.capitalPerCoin : 2 * WEEKLY_LONG_SHORT.hold * portfolio.capitalPerCoin,
    profit: traded.reduce((sum, { equity, initialCapital }) => sum + equity - initialCapital, 0),
    long: sorted(({ assetQuantity }) => assetQuantity > 0),
    short: sorted(({ assetQuantity }) => assetQuantity < 0),
    waiting: sorted(({ pendingAction }) => pendingAction !== null),
    skipped: skipped.map(({ symbol }) => symbol).sort(),
    accounts: accounts.length,
  };
}
