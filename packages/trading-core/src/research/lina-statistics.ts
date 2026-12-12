/**
 * What: Lina's confirmation statistics: Leg 1 (an e-process over interleaved streams), Leg 2 (a
 * recentred moving-block bootstrap), Holm inside a round, the DSR* filter, the discovery screen
 * with its lead guards, and the interval and uniformity checks the calibration uses.
 * Why: Revision 5, section 6. Leg 1 is valid whatever the dependence between days, coins and
 * rounds, because its wealth is a nonnegative supermartingale under the conditional null; the
 * betting fraction uses only past outcomes. Leg 2 adds protection for the unconditional null.
 * DSR* and the other conditions can only remove confirmations.
 */
import { normalCdf } from "../backtesting/multiple-testing.js";
import { holmAdjust, seededRandom } from "./statistics.js";

const DAY_MS = 86_400_000;

/**
 * Leg 1's betting rule, fixed in the round file: half Kelly from a running estimate of the mean
 * and second moment of z, seeded with `seedWeight` pseudo-days of the discovery result, clipped
 * to [0, 1/(2b)].
 */
export interface BettingRule {
  version: "half-kelly-clipped-v1";
  seedMean: number;
  seedSecondMoment: number;
  seedWeight: number;
}

/** The rule a round file records for a member, from its discovery z values. */
export function seedBettingRule(discoveryZ: readonly number[], seedWeight = 20): BettingRule {
  const n = discoveryZ.length;
  const mean = n ? discoveryZ.reduce((a, b) => a + b, 0) / n : 0;
  const second = n ? discoveryZ.reduce((a, b) => a + b * b, 0) / n : 0;
  return { version: "half-kelly-clipped-v1", seedMean: mean, seedSecondMoment: second, seedWeight };
}

/**
 * Betting fractions λ_1..λ_T for one stream. λ_t is computed from z_1..z_(t-1) only, so no
 * later outcome can change it.
 */
export function bettingFractions(z: readonly number[], rule: BettingRule, lossBound: number): number[] {
  const cap = 1 / (2 * lossBound);
  const fractions: number[] = [];
  let sum = rule.seedWeight * rule.seedMean;
  let squares = rule.seedWeight * rule.seedSecondMoment;
  let weight = rule.seedWeight;
  for (const value of z) {
    const mean = weight > 0 ? sum / weight : 0;
    const second = weight > 0 ? squares / weight : 0;
    const kelly = second > 1e-12 ? (0.5 * mean) / second : 0;
    fractions.push(Math.min(cap, Math.max(0, kelly)));
    sum += value;
    squares += value * value;
    weight += 1;
  }
  return fractions;
}

export interface EProcessResult {
  /** W_t after each event-day. */
  wealth: number[];
  final: number;
  max: number;
}

/** W_0 = 1, W_t = W_(t-1)(1 + λ_t z_t). Refuses a z below the loss bound -b. */
export function eProcess(z: readonly number[], rule: BettingRule, lossBound: number): EProcessResult {
  const fractions = bettingFractions(z, rule, lossBound);
  let wealth = 1;
  let max = 1;
  const path = z.map((value, t) => {
    if (!(value >= -lossBound - 1e-12)) {
      throw new Error(`z = ${value} is below the loss bound -${lossBound}: the measurement has no cap`);
    }
    wealth *= 1 + fractions[t] * value;
    max = Math.max(max, wealth);
    return wealth;
  });
  return { wealth: path, final: wealth, max };
}

/**
 * Streams needed so that, within a stream, every day's events have exited before the next
 * stream day's first entry. Event-days are the UTC days of the signal candles. The last signal
 * candle of day D opens at D + 1 day - c and exits `horizon` candles after the next open, at
 * D + 1 day + horizon·c; the earliest entry of day D + H is at D + H days + c. So
 * H = 1 + ceil((horizon - 1)·c / 1 day).
 */
export function streamCount(horizon: number, candleMs: number): number {
  return 1 + Math.max(0, Math.ceil(((horizon - 1) * candleMs) / DAY_MS));
}

export interface DayValue {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  value: number;
}

/** k for a member: clipSpreads × the standard deviation of its discovery z, at least 1e-6. */
export function clipWidth(discoveryZ: readonly number[], clipSpreads: number): number {
  const n = discoveryZ.length;
  if (n < 2) throw new Error("A clip width needs at least two discovery days");
  const mean = discoveryZ.reduce((a, b) => a + b, 0) / n;
  const spread = Math.sqrt(discoveryZ.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1));
  return Math.max(1e-6, clipSpreads * spread);
}

export const clip = (value: number, width: number) => Math.max(-width, Math.min(width, value));

export interface Leg1Result {
  streams: number;
  /** Final wealth of each stream. */
  wealth: number[];
  /** Ē, the streams' mean final wealth; with one stream, the path's maximum. */
  evidence: number;
  p: number;
}

/**
 * Leg 1 over event-days in time order. Days are split by calendar day into `streams`
 * interleaved streams (day number mod streams); each stream bets with the same fixed rule.
 * One stream uses Ville's inequality on its maximum; several use Markov's on their mean.
 */
export function leg1(days: readonly DayValue[], rule: BettingRule, lossBound: number, streams: number): Leg1Result {
  const grouped: number[][] = Array.from({ length: streams }, () => []);
  let previous = -Infinity;
  for (const { day, value } of days) {
    const number = Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
    if (!(number > previous)) throw new Error("Event-days must be distinct and in time order");
    previous = number;
    grouped[number % streams].push(value);
  }
  const results = grouped.map((stream) => eProcess(stream, rule, lossBound));
  const evidence = streams === 1 ? results[0].max : results.reduce((sum, { final }) => sum + final, 0) / streams;
  return { streams, wealth: results.map(({ final }) => final), evidence, p: Math.min(1, 1 / evidence) };
}

/**
 * Leg 1 of rules v2: z clipped to ±k, k from the member's discovery z, so the loss bound is k
 * and the betting cap 1/(2k). The rule and k are fixed by the round file before the slice. Its
 * proven null is E[clip(z) | F] ≤ 0; Leg 2 and the mean-net condition guard the plain mean.
 */
export function leg1Clipped(
  days: readonly DayValue[],
  discoveryZ: readonly number[],
  streams: number,
  settings: { clipSpreads: number; seedWeight: number },
): Leg1Result & { width: number } {
  const width = clipWidth(discoveryZ, settings.clipSpreads);
  const rule = seedBettingRule(discoveryZ.map((value) => clip(value, width)), settings.seedWeight);
  const clipped = days.map(({ day, value }) => ({ day, value: clip(value, width) }));
  return { ...leg1(clipped, rule, width, streams), width };
}

/**
 * Leg 2: one-sided p-value of mean(d) > 0 from a recentred moving-block bootstrap. Block sums
 * come from prefix sums, so each sample costs n / block steps.
 */
export function leg2(d: readonly number[], blockDays: number, samples: number, seed: number): number {
  const n = d.length;
  if (n < 2) return 1;
  const block = Math.max(1, Math.min(blockDays, n));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + d[i];
  const mean = prefix[n] / n;
  const starts = n - block + 1;
  const full = Math.floor(n / block);
  const rest = n - full * block;
  const random = seededRandom(seed);
  let atLeast = 0;
  for (let sample = 0; sample < samples; sample++) {
    let total = 0;
    for (let k = 0; k < full; k++) {
      const start = Math.floor(random() * starts);
      total += prefix[start + block] - prefix[start];
    }
    if (rest) {
      const start = Math.floor(random() * starts);
      total += prefix[start + rest] - prefix[start];
    }
    if (total / n - mean >= mean) atLeast++;
  }
  return (atLeast + 1) / (samples + 1);
}

/** Indexes rejected by Holm at `alpha`, in the input's order. */
export function holmRejects(pValues: readonly number[], alpha: number): boolean[] {
  return holmAdjust(pValues).map((p) => p <= alpha);
}

export interface SharpeEvidence {
  /** Sharpe ratio of the member's daily values, per event-day. */
  sharpe: number;
  eventDays: number;
  skewness: number;
  /** Raw kurtosis (3 for a normal). */
  kurtosis: number;
}

/**
 * DSR* = Φ(SR √(T-1)/√v − √(2 ln N)), with v = 1 − γ3 SR + ((γ4 − 1)/4) SR². Undefined below
 * the minimum event-days, where the Gaussian approximation is not trusted: the member fails.
 */
export function deflatedSharpeStar(evidence: SharpeEvidence, trials: number, minEventDays = 40): number | undefined {
  const { sharpe, eventDays, skewness, kurtosis } = evidence;
  if (eventDays < minEventDays || trials < 1) return undefined;
  const variance = 1 - skewness * sharpe + ((kurtosis - 1) / 4) * sharpe * sharpe;
  if (!(variance > 0)) return undefined;
  const statistic = (sharpe * Math.sqrt(eventDays - 1)) / Math.sqrt(variance);
  return normalCdf(statistic - Math.sqrt(2 * Math.log(trials)));
}

export function sharpeEvidence(values: readonly number[]): SharpeEvidence {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const m2 = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / n;
  const m3 = values.reduce((sum, value) => sum + (value - mean) ** 3, 0) / n;
  const m4 = values.reduce((sum, value) => sum + (value - mean) ** 4, 0) / n;
  const std = Math.sqrt(m2);
  return {
    sharpe: std > 0 ? mean / std : 0,
    eventDays: n,
    skewness: std > 0 ? m3 / std ** 3 : 0,
    kurtosis: m2 > 0 ? m4 / (m2 * m2) : 3,
  };
}

export interface RoundMember {
  id: string;
  /** Leg 1 and Leg 2 p-values of the member against its baseline. */
  leg1: number;
  leg2: number;
  /** Mean net return at double costs on the slice. */
  meanNet: number;
  /** A combination: both legs on z_combo - z_parent against its better parent. */
  versusParent?: { leg1: number; leg2: number };
  /** For a Sharpe-primary member: the evidence DSR* filters on. */
  sharpe?: SharpeEvidence;
}

export interface MemberDecision {
  id: string;
  /** p_h = max(p_e, p_b). */
  p: number;
  holm: boolean;
  versusParentHolm?: boolean;
  deflatedSharpe?: number;
  confirmed: boolean;
  reasons: string[];
}

/**
 * One round's decisions. The Holm family at the round's share holds every member's p_h and
 * every combination's test against its parent. A member is confirmed only if its own entry is
 * rejected, its parent test (if any) is rejected, its mean net is above 0, and, when
 * `trials` is given for a Sharpe-primary member, DSR* is at least the minimum. Every extra
 * condition can only remove a confirmation.
 */
export function decideRound(
  members: readonly RoundMember[],
  alphaShare: number,
  options: { trials?: number; deflatedSharpeMin?: number; minEventDays?: number } = {},
): MemberDecision[] {
  const family: number[] = [];
  const own = members.map((member) => family.push(Math.max(member.leg1, member.leg2)) - 1);
  const parent = members.map((member) =>
    member.versusParent ? family.push(Math.max(member.versusParent.leg1, member.versusParent.leg2)) - 1 : -1,
  );
  const rejected = holmRejects(family, alphaShare);
  return members.map((member, index) => {
    const reasons: string[] = [];
    const holm = rejected[own[index]];
    if (!holm) reasons.push("not rejected by Holm");
    const versusParentHolm = parent[index] >= 0 ? rejected[parent[index]] : undefined;
    if (versusParentHolm === false) reasons.push("does not beat its better parent");
    if (!(member.meanNet > 0)) reasons.push("mean net return not above 0");
    let deflatedSharpe: number | undefined;
    if (member.sharpe && options.trials !== undefined) {
      deflatedSharpe = deflatedSharpeStar(member.sharpe, options.trials, options.minEventDays);
      if (deflatedSharpe === undefined) reasons.push("too few event-days for DSR*");
      else if (deflatedSharpe < (options.deflatedSharpeMin ?? 0.95)) reasons.push("DSR* below the minimum");
    }
    return { id: member.id, p: family[own[index]], holm, versusParentHolm, deflatedSharpe, confirmed: reasons.length === 0, reasons };
  });
}

/** Holm at the rules' per-batch level across one discovery batch; failed trials enter with p = 1. */
export function screenBatch(pValues: readonly (number | undefined)[], batchLevel: number): boolean[] {
  return holmRejects(pValues.map((p) => p ?? 1), batchLevel);
}

/**
 * The smallest per-batch level at which a batch would give a lead: each trial's Holm-adjusted
 * p-value, for the trials that pass the guards; 1 when none does. The calibration's tuning run
 * records it, so the level can be chosen without running the screen again.
 */
export function batchLeadLevel(pValues: readonly (number | undefined)[], passesGuards: readonly boolean[]): number {
  const adjusted = holmAdjust(pValues.map((p) => p ?? 1));
  return Math.min(1, ...adjusted.filter((_, index) => passesGuards[index]));
}

export interface LeadGuardInput {
  /** The trial's daily d values on its discovery portion, in time order. */
  d: readonly number[];
  /** Mean d in each discovery block of its market. */
  blockMeans: readonly number[];
  /** Mean d of its grid neighbours, when it has any. */
  neighbourMeans?: readonly number[];
  minEventDays: number;
  /** Blocks of the eight that must share the sign. */
  minBlocks?: number;
}

/**
 * Revision 3's lead guards: enough event-days; grid neighbours with the same sign; the same
 * sign without the best five days; the same sign in at least six of the eight blocks.
 */
export function leadGuards(input: LeadGuardInput): string[] {
  const failed: string[] = [];
  const { d } = input;
  const mean = d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0;
  if (d.length < input.minEventDays) failed.push("too few event-days");
  if (!(mean > 0)) failed.push("mean excess not above 0");
  const withoutBest = [...d].sort((a, b) => a - b).slice(0, Math.max(0, d.length - 5));
  if (!(withoutBest.reduce((a, b) => a + b, 0) > 0)) failed.push("not positive without the best five days");
  const sameSign = input.blockMeans.filter((value) => value > 0).length;
  if (sameSign < (input.minBlocks ?? 6)) failed.push(`positive in ${sameSign} blocks, fewer than ${input.minBlocks ?? 6}`);
  if (input.neighbourMeans?.some((value) => !(value > 0))) failed.push("a grid neighbour has the other sign");
  return failed;
}

/** Binomial upper tail helper: P(X <= k) for X ~ Bin(n, p). */
function binomialCdf(k: number, n: number, p: number): number {
  if (k < 0) return 0;
  if (k >= n) return 1;
  if (p <= 0) return 1;
  if (p >= 1) return 0;
  // In logs: (1 - p)^n underflows for large n.
  const logs: number[] = [n * Math.log1p(-p)];
  for (let i = 1; i <= k; i++) logs.push(logs[i - 1] + Math.log((n - i + 1) / i) + Math.log(p / (1 - p)));
  const top = Math.max(...logs);
  return Math.min(1, Math.exp(top) * logs.reduce((sum, value) => sum + Math.exp(value - top), 0));
}

/** 95% (by default) Clopper-Pearson interval for k successes in n trials. */
export function clopperPearson(successes: number, trials: number, confidence = 0.95): { low: number; high: number } {
  const tail = (1 - confidence) / 2;
  const search = (test: (p: number) => boolean) => {
    let low = 0;
    let high = 1;
    for (let i = 0; i < 60; i++) {
      const middle = (low + high) / 2;
      if (test(middle)) high = middle;
      else low = middle;
    }
    return (low + high) / 2;
  };
  const high = successes >= trials ? 1 : search((p) => binomialCdf(successes, trials, p) <= tail);
  const low = successes <= 0 ? 0 : search((p) => 1 - binomialCdf(successes - 1, trials, p) >= tail);
  return { low, high };
}

/** Kolmogorov-Smirnov test of values against Uniform(0, 1): the statistic and its p-value. */
export function ksUniform(values: readonly number[]): { statistic: number; p: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  let statistic = 0;
  sorted.forEach((value, i) => {
    statistic = Math.max(statistic, (i + 1) / n - value, value - i / n);
  });
  const lambda = (Math.sqrt(n) + 0.12 + 0.11 / Math.sqrt(n)) * statistic;
  let p = 0;
  for (let j = 1; j <= 100; j++) p += 2 * (-1) ** (j - 1) * Math.exp(-2 * j * j * lambda * lambda);
  return { statistic, p: Math.min(1, Math.max(0, p)) };
}
