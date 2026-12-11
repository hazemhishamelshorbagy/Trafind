/**
 * What: Forward test 1's pass rules for each idea, and the comparison of the live accounts'
 * orders with the replay's.
 * Why: docs/strategy-research.md fixed the rules before the test began; the decision applies them
 * to the replay at double costs, and only after checking that it opened what the live accounts did.
 */
import { calculateMean } from "@trafind/trading-core";
import { getLosingShare } from "../backtesting/study-tools.js";

export type Verdict = "PASSED" | "FAILED" | "UNCLEAR";

export interface RuleCheck {
  rule: number;
  text: string;
  value: string;
  passed: boolean;
}

const pct = (value: number) => `${(100 * value).toFixed(1)}%`;
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
const toReturns = (values: number[]) => values.slice(1).map((value, index) => value / values[index] - 1);

export function getDrawdown(values: number[]): number {
  let peak = values[0];
  return values.reduce((worst, value) => Math.max(worst, 1 - value / (peak = Math.max(peak, value))), 0);
}

export function getCorrelation(left: number[], right: number[]): number {
  const a = calculateMean(left);
  const b = calculateMean(right);
  let both = 0;
  let x = 0;
  let y = 0;
  left.forEach((value, index) => {
    both += (value - a) * (right[index] - b);
    x += (value - a) ** 2;
    y += (right[index] - b) ** 2;
  });
  return x && y ? both / Math.sqrt(x * y) : 0;
}

/** The change of each whole week, from the first value. */
export function toWeeks(values: number[]): number[] {
  const weeks: number[] = [];
  for (let day = 0; day + 7 < values.length; day += 7) {
    weeks.push(values[day + 7] - values[day]);
  }
  return weeks;
}

function decide(checks: RuleCheck[], lossRule: number): Verdict {
  if (checks.every(({ passed }) => passed)) {
    return "PASSED";
  }
  return checks.find(({ rule }) => rule === lossRule)?.passed === false ? "FAILED" : "UNCLEAR";
}

/**
 * Idea A. `curve` and `bitcoin` are the portfolio's value and Bitcoin's close at the Sunday close
 * before the start and at each day's close after it.
 */
export function judgeWeeklyIdea(input: { capital: number; curve: number[]; bitcoin: number[]; positions: number }) {
  const { capital, curve, bitcoin, positions } = input;
  const weeks = toWeeks(curve);
  const profit = curve[curve.length - 1] / capital - 1;
  const drawdown = getDrawdown(curve);
  const correlation = getCorrelation(toReturns(curve), toReturns(bitcoin));
  const worstWeek = weeks.length ? Math.min(...weeks) / capital : 0;
  const losingShare = getLosingShare(weeks);
  const checks: RuleCheck[] = [
    { rule: 1, text: "The 26 weeks make a profit", value: pct(profit), passed: profit > 0 },
    { rule: 2, text: "Worst drawdown below 25%", value: pct(drawdown), passed: drawdown < 0.25 },
    { rule: 3, text: "Correlation with Bitcoin between -0.3 and 0.3", value: correlation.toFixed(2), passed: Math.abs(correlation) <= 0.3 },
    { rule: 4, text: "No week loses more than 15%", value: pct(worstWeek), passed: worstWeek >= -0.15 },
    { rule: 5, text: "At least 60 positions", value: String(positions), passed: positions >= 60 },
    { rule: 6, text: "At most 20% of resamples make no profit", value: pct(losingShare), passed: losingShare <= 0.2 },
  ];
  return { checks, verdict: decide(checks, 1) };
}

/** Idea B, on the positions opened in the first 13 weeks. */
export function judgeListingIdea(positions: { pnl: number; stopped: boolean }[]) {
  const pnls = positions.map(({ pnl }) => pnl);
  const average = pnls.length ? calculateMean(pnls) : 0;
  const withoutBest = pnls.length ? total(pnls) - Math.max(...pnls) : 0;
  const stoppedShare = pnls.length ? positions.filter(({ stopped }) => stopped).length / pnls.length : 0;
  const losingShare = pnls.length ? getLosingShare(pnls) : 1;
  const checks: RuleCheck[] = [
    { rule: 7, text: "The average position makes a profit", value: average.toFixed(1), passed: pnls.length > 0 && average > 0 },
    { rule: 8, text: "At least 20 positions in the first 13 weeks", value: String(pnls.length), passed: pnls.length >= 20 },
    { rule: 9, text: "A profit without the best position", value: withoutBest.toFixed(1), passed: pnls.length > 0 && withoutBest > 0 },
    { rule: 10, text: "At most 25% hit the emergency stop", value: pct(stoppedShare), passed: pnls.length > 0 && stoppedShare <= 0.25 },
    { rule: 11, text: "At most 20% of resamples make no profit", value: pct(losingShare), passed: losingShare <= 0.2 },
  ];
  // With no position there is no loss to fail on: too few positions is unclear.
  return { checks, verdict: pnls.length === 0 ? ("UNCLEAR" as const) : decide(checks, 7) };
}

export interface OrderFill {
  symbol: string;
  /** The open of the hour the order filled in. */
  time: number;
  action: "BUY" | "SELL";
  price: number;
  reason: string;
}

const orderKey = ({ symbol, time, action }: OrderFill) => `${symbol} ${new Date(time).toISOString()} ${action}`;

/** The same order is the same coin, hour and side; prices are compared for the matched ones. */
export function matchOrders(live: OrderFill[], replay: OrderFill[]) {
  const replayed = new Map(replay.map((fill) => [orderKey(fill), fill]));
  const seen = new Set<string>();
  const onlyLive: OrderFill[] = [];
  let largestPriceGap = 0;
  for (const fill of live) {
    const other = replayed.get(orderKey(fill));
    if (!other) {
      onlyLive.push(fill);
      continue;
    }
    seen.add(orderKey(fill));
    largestPriceGap = Math.max(largestPriceGap, Math.abs(fill.price / other.price - 1));
  }
  return {
    matched: seen.size,
    onlyLive,
    onlyReplay: replay.filter((fill) => !seen.has(orderKey(fill))),
    largestPriceGap,
  };
}
