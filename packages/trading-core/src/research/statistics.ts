/**
 * What: Shared research statistics: summary with a t test, Holm's correction, a seeded block
 * bootstrap, and correlation.
 * Why: Every study must report the same numbers the same way, so results can be compared and
 * a result found among many tries is corrected for them.
 */
import { normalCdf } from "../backtesting/multiple-testing.js";

export interface SampleSummary {
  n: number;
  mean: number;
  median: number;
  std: number;
  p05: number;
  p95: number;
  /** Share of values above zero. */
  positive: number;
  /** Mean over its standard error. */
  t: number;
  /** Two-sided p-value of the mean being zero (normal approximation). */
  p: number;
}

export function summarizeSample(values: readonly number[]): SampleSummary {
  const n = values.length;
  if (!values.every(Number.isFinite)) throw new Error("Values must be finite");
  if (n === 0) return { n: 0, mean: 0, median: 0, std: 0, p05: 0, p95: 0, positive: 0, t: 0, p: 1 };
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const std = n > 1 ? Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1)) : 0;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.round(share * (n - 1))];
  const t = std > 0 ? mean / (std / Math.sqrt(n)) : 0;
  return {
    n, mean, median: at(0.5), std, p05: at(0.05), p95: at(0.95),
    positive: values.filter((value) => value > 0).length / n,
    t, p: std > 0 ? 2 * (1 - normalCdf(Math.abs(t))) : 1,
  };
}

/** Holm-Bonferroni adjusted p-values, in the input's order. */
export function holmAdjust(pValues: readonly number[]): number[] {
  const order = pValues.map((p, index) => ({ p, index })).sort((a, b) => a.p - b.p);
  const adjusted = new Array<number>(pValues.length);
  let running = 0;
  order.forEach(({ p, index }, rank) => {
    running = Math.max(running, Math.min(1, (pValues.length - rank) * p));
    adjusted[index] = running;
  });
  return adjusted;
}

/** A repeatable random number generator (mulberry32). */
export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BootstrapResult {
  /** 5th and 95th percentiles of the resampled total. */
  low: number;
  high: number;
  /** Share of resamples whose total is not above zero. */
  noProfitShare: number;
}

/**
 * Moving-block bootstrap of a series' total. Blocks keep runs of good and bad days together,
 * which a day-by-day resample would break apart.
 */
export function blockBootstrap(values: readonly number[], blockLength = 20, samples = 10_000, seed = 20261211): BootstrapResult {
  if (!values.length) return { low: 0, high: 0, noProfitShare: 1 };
  const block = Math.max(1, Math.min(blockLength, values.length));
  const random = seededRandom(seed);
  const totals: number[] = [];
  for (let sample = 0; sample < samples; sample++) {
    let total = 0;
    let taken = 0;
    while (taken < values.length) {
      const start = Math.floor(random() * (values.length - block + 1));
      for (let k = 0; k < block && taken < values.length; k++, taken++) total += values[start + k];
    }
    totals.push(total);
  }
  totals.sort((a, b) => a - b);
  return {
    low: totals[Math.floor(0.05 * (samples - 1))],
    high: totals[Math.floor(0.95 * (samples - 1))],
    noProfitShare: totals.filter((total) => total <= 0).length / samples,
  };
}

export function correlation(left: readonly number[], right: readonly number[]): number {
  if (left.length !== right.length || left.length < 3) throw new Error("Series must match and hold three values");
  const meanLeft = left.reduce((a, b) => a + b, 0) / left.length;
  const meanRight = right.reduce((a, b) => a + b, 0) / right.length;
  let cov = 0, varLeft = 0, varRight = 0;
  for (let i = 0; i < left.length; i++) {
    cov += (left[i] - meanLeft) * (right[i] - meanRight);
    varLeft += (left[i] - meanLeft) ** 2;
    varRight += (right[i] - meanRight) ** 2;
  }
  return varLeft > 0 && varRight > 0 ? cov / Math.sqrt(varLeft * varRight) : 0;
}
