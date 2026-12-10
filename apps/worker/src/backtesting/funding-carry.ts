/**
 * What: Adds up what a Spot purchase with an equal Futures short earns from funding.
 * Why: Study 5 of docs/strategy-research.md asks whether a two-sided engine is worth
 * building. Prices, liquidation, and rebalancing are left out on purpose.
 */
export type FundingEvent = readonly [time: number, rate: number];

export interface CarryConfig {
  /** Opening, or closing, both sides, as a share of the position. */
  costPerChange: number;
  /** Money tied up for each unit of position. */
  capital: number;
  /** Yearly interest on cash that is not in a position. */
  cashRate: number;
}

const YEAR_MS = 365 * 86_400_000;
const SIGNAL_MS = 7 * 86_400_000;
const OPEN_AT = 0.15;
const CLOSE_BELOW = 0.05;

/**
 * The yearly return on the capital. `isOpenAfter[i]` says whether a position is held from
 * event i to the next one, whose rate it then receives. It is closed at `end`.
 */
export function calculateCarry(events: FundingEvent[], isOpenAfter: boolean[], end: number, config: CarryConfig) {
  let profit = 0;
  let openTime = 0;
  let changes = 0;
  events.forEach(([time], index) => {
    const next = events[index + 1];
    const duration = (next?.[0] ?? end) - time;
    if (isOpenAfter[index] !== (isOpenAfter[index - 1] ?? false)) {
      changes++;
    }
    if (isOpenAfter[index]) {
      openTime += duration;
      profit += next?.[1] ?? 0;
    } else {
      profit += config.capital * config.cashRate * (duration / YEAR_MS);
    }
  });
  if (isOpenAfter[events.length - 1]) {
    changes++;
  }
  profit -= changes * config.costPerChange;
  const duration = end - events[0][0];
  return { yearly: (profit / config.capital) * (YEAR_MS / duration), openShare: openTime / duration, changes };
}

/** Opens when the last 7 days paid at least 15% a year, and closes below 5%. */
export function chooseByRecentFunding(history: FundingEvent[], start: number): boolean[] {
  const choices: boolean[] = [];
  let first = 0;
  let isOpen = false;
  history.forEach(([time], index) => {
    if (time < start) {
      return;
    }
    while (history[first][0] <= time - SIGNAL_MS) {
      first++;
    }
    const recent = history.slice(first, index + 1).reduce((sum, [, rate]) => sum + rate, 0);
    const yearly = recent * (YEAR_MS / SIGNAL_MS);
    isOpen = isOpen ? yearly >= CLOSE_BELOW : yearly >= OPEN_AT;
    choices.push(isOpen);
  });
  return choices;
}

/** The choices with the highest possible profit, known only afterwards. */
export function chooseWithHindsight(events: FundingEvent[], end: number, config: CarryConfig): boolean[] {
  // Best profit so far when flat and when open, and the choice before each.
  let flat = 0;
  let open = -Infinity;
  const cameFromOpen: Array<[flat: boolean, open: boolean]> = [];
  events.forEach(([time], index) => {
    const next = events[index + 1];
    const interest = config.capital * config.cashRate * (((next?.[0] ?? end) - time) / YEAR_MS);
    const closing = open - config.costPerChange;
    const opening = flat - config.costPerChange;
    cameFromOpen.push([closing > flat, open >= opening]);
    [flat, open] = [Math.max(flat, closing) + interest, Math.max(open, opening) + (next?.[1] ?? 0)];
  });
  let isOpen = open - config.costPerChange > flat;
  const choices: boolean[] = [];
  for (let index = events.length - 1; index >= 0; index--) {
    choices[index] = isOpen;
    isOpen = cameFromOpen[index][isOpen ? 1 : 0];
  }
  return choices;
}
