/**
 * What: Explains in words what a practice account last looked at and what it waits for.
 * Why: The sentences must follow from stored facts, so they are tested apart from the room.
 */
import { formatPercent } from "./format";
import type { PaperAccount } from "./types";

/** The worker needs a moment to store and process a candle after it closes. */
const PROCESSING_TIME = 15 * 60_000;

const sideOf = (fast: number, slow: number) => (fast < slow ? "below" : "above");

/** How far EMA 20 is from EMA 100, without a sign: the sentence names the side. */
export function describeGap({ fast, slow }: { fast: number; slow: number }): string {
  return `${formatPercent(Math.abs(fast / slow - 1) * 100).replace("+", "")} ${sideOf(fast, slow)}`;
}

export function explainCheck(account: PaperAccount, now: number): string | null {
  const { lastCheck, position } = account;
  if (!lastCheck || account.status !== "active") {
    return null;
  }
  if (now > Date.parse(lastCheck.nextAt) + PROCESSING_TIME) {
    return "A newer candle has closed, but I haven't processed it. The worker may be off.";
  }
  if (lastCheck.waitingOrder) {
    return `I have a signal. My ${lastCheck.waitingOrder} order fills at the next hourly open.`;
  }
  if (position.hasOpenPosition) {
    return lastCheck.averages
      ? `I keep it until EMA 20 is ${position.direction === "short" ? "above" : "below"} EMA 100, or a loss limit closes it.`
      : "I keep it until the strategy or a loss limit closes it.";
  }
  if (account.risk.maxDrawdownLocked) {
    return null;
  }
  if (!lastCheck.averages) {
    return "No signal, so I'm waiting.";
  }
  const { fast, slow } = lastCheck.averages;
  const trend = fast < slow ? "down" : "up";
  return `No trade: the trend is already ${trend}, and I only enter when EMA 20 crosses EMA 100. I'm waiting for the next cross.`;
}
