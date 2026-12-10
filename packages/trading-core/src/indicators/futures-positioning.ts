/**
 * What: Ranks recent funding and open interest changes against their own past.
 * Why: "High" funding differs by coin and year, so strategies compare each value
 * with the weeks before it. Every value uses only what was public at its time.
 */
const HOUR_MS = 3_600_000;
/** Open interest measured at the decision itself is not published yet. */
const OPEN_INTEREST_DELAY_HOURS = 1;
const MIN_KNOWN_SHARE = 0.9;

export interface PositioningSettings {
  fundingHours: number;
  changeHours: number;
  rankHours: number;
}

/** 0 is lower than all earlier values, 1 is higher than all. Undefined is unknown. */
export interface Positioning {
  fundingRank?: number;
  openInterestRank?: number;
}

/** By decision time in milliseconds: the moment a candle has closed. */
export type PositioningByTime = ReadonlyMap<number, Positioning>;

/** Share of the `window` values before each one that are below it. Equal ones count half. */
export function rankAgainstPast(values: readonly (number | undefined)[], window: number): (number | undefined)[] {
  return values.map((value, index) => {
    if (value === undefined || index < window) {
      return undefined;
    }
    let known = 0;
    let below = 0;
    for (let past = index - window; past < index; past++) {
      const other = values[past];
      if (other !== undefined) {
        known++;
        below += other < value ? 1 : other === value ? 0.5 : 0;
      }
    }
    return known >= window * MIN_KNOWN_SHARE ? below / known : undefined;
  });
}

/**
 * Ranks for every full hour from `start` to `end`. Both maps are keyed by time in
 * milliseconds, and funding must be complete from `start`.
 */
export function calculatePositioning(
  fundingRates: ReadonlyMap<number, number>,
  openInterest: ReadonlyMap<number, number>,
  start: Date,
  end: Date,
  { fundingHours, changeHours, rankHours }: PositioningSettings,
): PositioningByTime {
  const first = start.getTime();
  const times = Array.from({ length: (end.getTime() - first) / HOUR_MS + 1 }, (_, hour) => first + hour * HOUR_MS);

  const funding = times.map((time, hour) => {
    if (hour < fundingHours) {
      return undefined;
    }
    let sum = 0;
    for (let back = fundingHours; back >= 1; back--) {
      sum += fundingRates.get(time - back * HOUR_MS) ?? 0;
    }
    // Equal sums must compare as equal, whatever order they were added in.
    return Number(sum.toFixed(10));
  });
  const change = times.map((time) => {
    const latest = time - OPEN_INTEREST_DELAY_HOURS * HOUR_MS;
    const now = openInterest.get(latest);
    const before = openInterest.get(latest - changeHours * HOUR_MS);
    return now && before ? now / before - 1 : undefined;
  });

  const fundingRanks = rankAgainstPast(funding, rankHours);
  const changeRanks = rankAgainstPast(change, rankHours);
  return new Map(
    times.map((time, hour) => [time, { fundingRank: fundingRanks[hour], openInterestRank: changeRanks[hour] }]),
  );
}
