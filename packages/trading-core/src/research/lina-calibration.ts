/**
 * What: Lina's calibration simulator (Revision 5, section 6.9): seeded market generators and a
 * simulated campaign that runs the statistical part of the loop as built: K batches of
 * screening with the lead guards, then R confirmation rounds on later days of the same series
 * (embargo, both legs, Holm at each round's share from the alpha ledger).
 * Why: The proof covers Leg 1 under the conditional null; simulation checks the implementation
 * and measures what the proof does not cover: the screen's null passage, the bootstrap's
 * uniformity, Leg 2 on an edge that averages zero, and power. It is never the guarantee.
 * Signals here are random coin-days; proposers, pre-screen and the data split arrive in C2,
 * and the calibration runs again then.
 */
import { spendRound, type AlphaSpend } from "./alpha-ledger.js";
import { LINA_RULES_V1, type LinaMarket } from "./lina-rules.js";
import {
  decideRound,
  ksUniform,
  clopperPearson,
  leadGuards,
  leg1,
  leg2,
  screenBatch,
  seedBettingRule,
  streamCount,
  type DayValue,
} from "./lina-statistics.js";
import { DOUBLE_ROUND_TRIP, relativeLossBound } from "./measurement-block.js";
import { seededRandom } from "./statistics.js";

const DAY_MS = 86_400_000;
const START = Date.parse("2021-01-01T00:00:00Z");

export type CalibrationGenerator = "real-blocks" | "factor-garch" | "adversarial" | "planted";

/** Daily returns: one row per day, one column per coin of that day's universe. */
export type ReturnRows = readonly (readonly number[])[];

export interface CalibrationSetup {
  coins: number;
  discoveryDays: number;
  /** Discovery blocks for the "same sign in 6 of 8 blocks" guard. */
  blocks: number;
  batches: number;
  batchSize: number;
  rounds: number;
  embargoDays: number;
  sliceDays: number;
  bootstrapSamples: number;
  blockDays: number;
  minEventDays: number;
  minSliceEventDays: number;
  screenLevel: number;
  /** Daily candles held for one candle. */
  horizon: number;
}

export const CALIBRATION_SETUP_V1: CalibrationSetup = Object.freeze({
  coins: 20,
  discoveryDays: 600,
  blocks: 8,
  batches: LINA_RULES_V1.screen.batches,
  batchSize: LINA_RULES_V1.screen.maxBatchSize,
  rounds: LINA_RULES_V1.alpha.rounds,
  embargoDays: LINA_RULES_V1.confirmation.embargoDays,
  sliceDays: 160,
  bootstrapSamples: LINA_RULES_V1.confirmation.bootstrapSamples,
  blockDays: LINA_RULES_V1.confirmation.bootstrapBlockDays,
  minEventDays: LINA_RULES_V1.discovery.minEventDays,
  minSliceEventDays: LINA_RULES_V1.confirmation.minEventDaysPerSlice,
  screenLevel: LINA_RULES_V1.screen.level,
  horizon: 1,
});

function normal(random: () => number): () => number {
  let spare: number | undefined;
  return () => {
    if (spare !== undefined) {
      const value = spare;
      spare = undefined;
      return value;
    }
    const u = Math.max(random(), 1e-300);
    const v = random();
    const radius = Math.sqrt(-2 * Math.log(u));
    spare = radius * Math.sin(2 * Math.PI * v);
    return radius * Math.cos(2 * Math.PI * v);
  };
}

/** Student-t with ν degrees of freedom, scaled to unit variance. */
function studentT(gauss: () => number, nu: number): number {
  let chi = 0;
  for (let k = 0; k < nu; k++) chi += gauss() ** 2;
  return gauss() / Math.sqrt(chi / nu) / Math.sqrt(nu / (nu - 2));
}

export interface MarketPath {
  /** Day by coin returns, close to close. */
  returns: Float64Array[];
  /** +1 or -1 by day: the persistent regime the adversarial edge follows. */
  regime: Int8Array;
}

/**
 * A factor model with GARCH(1,1) Student-t (ν = 4) market and coin shocks, and a two-state
 * persistent regime (stays with probability 0.98) that shifts drift and volatility.
 */
export function factorGarchPath(days: number, coins: number, seed: number): MarketPath {
  const random = seededRandom(seed);
  const gauss = normal(random);
  const returns: Float64Array[] = [];
  const regime = new Int8Array(days);
  const betas = Array.from({ length: coins }, () => 0.7 + 0.6 * random());
  let state: 1 | -1 = random() < 0.5 ? 1 : -1;
  let marketVariance = 1.2e-3;
  let shock = 0;
  const idioVariance = new Float64Array(coins).fill(9e-4);
  const idioShock = new Float64Array(coins);
  for (let t = 0; t < days; t++) {
    if (random() > 0.98) state = state === 1 ? -1 : 1;
    regime[t] = state;
    marketVariance = 2.4e-5 + 0.08 * shock * shock + 0.9 * marketVariance;
    const scale = state === 1 ? 1 : 1.6;
    shock = Math.sqrt(marketVariance) * studentT(gauss, 4);
    const factor = (state === 1 ? 0.001 : -0.002) + scale * shock;
    const row = new Float64Array(coins);
    for (let c = 0; c < coins; c++) {
      idioVariance[c] = 1.8e-5 + 0.08 * idioShock[c] ** 2 + 0.9 * idioVariance[c];
      idioShock[c] = Math.sqrt(idioVariance[c]) * studentT(gauss, 4);
      row[c] = Math.max(-0.95, betas[c] * factor + idioShock[c]);
    }
    returns.push(row);
  }
  return { returns, regime };
}

/**
 * Real daily returns resampled in 20-day blocks: keeps volatility clustering and cross-coin
 * correlation; signals are random, so they are shuffled across dates by construction.
 */
export function realBlocksPath(rows: ReturnRows, days: number, coins: number, seed: number, blockDays = 20): MarketPath {
  const usable = rows.filter((row) => row.length >= coins);
  if (usable.length < blockDays * 2) throw new Error("Too few real days with a full universe");
  const random = seededRandom(seed);
  const returns: Float64Array[] = [];
  while (returns.length < days) {
    const start = Math.floor(random() * (usable.length - blockDays + 1));
    for (let k = 0; k < blockDays && returns.length < days; k++) returns.push(Float64Array.from(usable[start + k].slice(0, coins)));
  }
  return { returns, regime: new Int8Array(days).fill(1) };
}

type TrialKind = "null" | "adversarial" | "planted";

interface Trial {
  kind: TrialKind;
  side: 1 | -1;
  /** Chance that a coin is selected on a day. */
  rate: number;
  /** Added daily return of a selected coin (times the regime for the adversarial kind). */
  effect: number;
  seed: number;
}

interface DaySeries {
  days: number[];
  x: number[];
  z: number[];
  d: number[];
}

function measureTrial(path: MarketPath, trial: Trial, from: number, to: number, cost: number, floor: number): DaySeries {
  const random = seededRandom(trial.seed + from * 7919);
  const series: DaySeries = { days: [], x: [], z: [], d: [] };
  for (let t = from; t < to && t + 1 < path.returns.length; t++) {
    const next = path.returns[t + 1];
    let sum = 0;
    let count = 0;
    let base = 0;
    const edge = trial.kind === "adversarial" ? trial.effect * path.regime[t + 1] : trial.effect;
    for (let c = 0; c < next.length; c++) {
      const own = Math.max(trial.side * next[c] - cost, -1 - cost);
      base += own;
      if (random() < trial.rate) {
        sum += Math.max(trial.side * next[c] + edge - cost, -1 - cost);
        count++;
      }
    }
    if (!count) continue;
    const x = sum / count;
    const y = base / next.length;
    series.days.push(t);
    series.x.push(x);
    series.z.push((1 + x) / Math.max(1 + y, floor) - 1);
    series.d.push(x - y);
  }
  return series;
}

const dayString = (t: number) => new Date(START + t * DAY_MS).toISOString().slice(0, 10);
const mean = (values: readonly number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

export interface CampaignOutcome {
  /** Null trials that became leads. */
  nullLeads: number;
  leads: number;
  /** Leg 1 alone confirmed a true-null member in some round. */
  leg1FalseConfirmation: boolean;
  /** Both legs (and the mean condition) confirmed a true-null member. */
  bothFalseConfirmation: boolean;
  /** Both legs confirmed an adversarial member (a true H0', false H0). */
  adversarialConfirmed: boolean;
  plantedTrials: number;
  plantedLeads: number;
  plantedConfirmed: number;
  /** Discovery bootstrap p-value of the campaign's first null trial. */
  firstNullP?: number;
}

export interface CampaignOptions {
  generator: CalibrationGenerator;
  market: LinaMarket;
  seed: number;
  setup?: CalibrationSetup;
  realRows?: ReturnRows;
  /** Daily Sharpe of d planted in "planted" trials. */
  plantedSharpe?: number;
}

/** One simulated campaign, from its first batch to its last round. */
export function simulateCampaign(options: CampaignOptions): CampaignOutcome {
  const setup = options.setup ?? CALIBRATION_SETUP_V1;
  const totalDays = setup.discoveryDays + setup.rounds * (setup.embargoDays + setup.sliceDays) + 2;
  const path =
    options.generator === "real-blocks"
      ? realBlocksPath(options.realRows ?? [], totalDays, setup.coins, options.seed, setup.blockDays)
      : factorGarchPath(totalDays, setup.coins, options.seed);
  const market = options.market === "SPOT" ? "SPOT" : "USD_M_FUTURES";
  const cost = DOUBLE_ROUND_TRIP[market];
  const floor = 0.05;
  const bound = relativeLossBound({ costs: { name: "", roundTrip: cost }, denominatorFloor: floor });
  const streams = streamCount(setup.horizon, DAY_MS);
  const random = seededRandom(options.seed ^ 0x5bd1e995);

  // The planted effect: the daily Sharpe of d asked for, from a pilot null trial's spread.
  let plantedEffect = 0;
  if (options.generator === "planted") {
    const pilot = measureTrial(path, { kind: "null", side: 1, rate: 0.15, effect: 0, seed: options.seed + 1 }, 0, setup.discoveryDays, cost, floor);
    const spread = Math.sqrt(mean(pilot.d.map((value) => (value - mean(pilot.d)) ** 2)));
    plantedEffect = (options.plantedSharpe ?? 0.2) * spread;
  }

  const outcome: CampaignOutcome = {
    nullLeads: 0,
    leads: 0,
    leg1FalseConfirmation: false,
    bothFalseConfirmation: false,
    adversarialConfirmed: false,
    plantedTrials: 0,
    plantedLeads: 0,
    plantedConfirmed: 0,
  };
  const leads: { trial: Trial; discoveryZ: number[] }[] = [];
  const blockLength = Math.floor(setup.discoveryDays / setup.blocks);
  let trialSeed = options.seed * 1000;
  for (let batch = 0; batch < setup.batches; batch++) {
    const trials: Trial[] = Array.from({ length: setup.batchSize }, (_, index): Trial => {
      const kind: TrialKind =
        options.generator === "adversarial" && index % 4 === 0
          ? "adversarial"
          : options.generator === "planted" && index % 6 === 0
            ? "planted"
            : "null";
      return {
        kind,
        side: market === "SPOT" || random() < 0.5 ? 1 : -1,
        rate: 0.05 + 0.25 * random(),
        effect: kind === "planted" ? plantedEffect : kind === "adversarial" ? 0.004 : 0,
        seed: ++trialSeed,
      };
    });
    const measured = trials.map((trial) => measureTrial(path, trial, 0, setup.discoveryDays, cost, floor));
    const pValues = measured.map((series) =>
      series.d.length >= 2 ? leg2(series.d, setup.blockDays, setup.bootstrapSamples, (options.seed + batch) | 0) : undefined,
    );
    if (batch === 0) outcome.firstNullP = pValues[trials.findIndex(({ kind }) => kind === "null")];
    const passed = screenBatch(pValues, setup.screenLevel, setup.batches);
    trials.forEach((trial, index) => {
      if (trial.kind === "planted") outcome.plantedTrials++;
      if (!passed[index]) return;
      const series = measured[index];
      const blockMeans = Array.from({ length: setup.blocks }, (_, block) =>
        mean(series.d.filter((_, k) => Math.floor(series.days[k] / blockLength) === block)),
      );
      if (leadGuards({ d: series.d, blockMeans, minEventDays: setup.minEventDays }).length) return;
      leads.push({ trial, discoveryZ: series.z });
      outcome.leads++;
      if (trial.kind === "null") outcome.nullLeads++;
      if (trial.kind === "planted") outcome.plantedLeads++;
    });
  }

  // Confirmation: every unconfirmed lead is a member of each round, on its slice after the embargo.
  let ledger: AlphaSpend[] = [];
  const confirmed = new Set<number>();
  for (let round = 1; round <= setup.rounds; round++) {
    ledger = spendRound(ledger, { market: options.market, campaignId: `sim-${options.seed}`, round, campaignAlpha: 0.05, rounds: setup.rounds });
    const share = ledger[ledger.length - 1].share;
    const members = leads.map((lead, index) => ({ lead, index })).filter(({ index }) => !confirmed.has(index));
    if (!members.length) continue;
    const sliceStart = setup.discoveryDays + (round - 1) * (setup.embargoDays + setup.sliceDays) + setup.embargoDays;
    const tested = members.map(({ lead, index }) => {
      const series = measureTrial(path, lead.trial, sliceStart, sliceStart + setup.sliceDays, cost, floor);
      const enough = series.days.length >= setup.minSliceEventDays;
      const days: DayValue[] = series.days.map((t, k) => ({ day: dayString(t), value: series.z[k] }));
      const legOne = enough ? leg1(days, seedBettingRule(lead.discoveryZ), bound, streams).p : 1;
      const legTwo = enough ? leg2(series.d, setup.blockDays, setup.bootstrapSamples, (options.seed + 97 * round) | 0) : 1;
      return { index, kind: lead.trial.kind, legOne, legTwo, meanNet: mean(series.x) };
    });
    const both = decideRound(tested.map((m) => ({ id: String(m.index), leg1: m.legOne, leg2: m.legTwo, meanNet: m.meanNet })), share);
    const legOneOnly = decideRound(tested.map((m) => ({ id: String(m.index), leg1: m.legOne, leg2: 0, meanNet: 1 })), share);
    tested.forEach((member, k) => {
      if (legOneOnly[k].confirmed && member.kind === "null") outcome.leg1FalseConfirmation = true;
      if (!both[k].confirmed) return;
      confirmed.add(member.index);
      if (member.kind === "null") outcome.bothFalseConfirmation = true;
      if (member.kind === "adversarial") outcome.adversarialConfirmed = true;
      if (member.kind === "planted") outcome.plantedConfirmed++;
    });
  }
  return outcome;
}

export interface Proportion {
  count: number;
  of: number;
  share: number;
  low: number;
  high: number;
}

export function proportion(count: number, of: number): Proportion {
  const { low, high } = clopperPearson(count, of);
  return { count, of, share: of ? count / of : 0, low, high };
}

export interface CalibrationSummary {
  generator: CalibrationGenerator;
  market: LinaMarket;
  campaigns: number;
  plantedSharpe?: number;
  anyLead: Proportion;
  leg1FalseConfirmation: Proportion;
  bothFalseConfirmation: Proportion;
  adversarialConfirmed?: Proportion;
  plantedLead?: Proportion;
  plantedConfirmed?: Proportion;
  bootstrapUniformity?: { statistic: number; p: number; values: number };
}

/** Runs `campaigns` seeded campaigns of one generator and market, and summarises them. */
export function runCalibration(options: Omit<CampaignOptions, "seed"> & { campaigns: number; firstSeed: number }): CalibrationSummary {
  const outcomes = Array.from({ length: options.campaigns }, (_, index) => simulateCampaign({ ...options, seed: options.firstSeed + index }));
  const count = (test: (outcome: CampaignOutcome) => boolean) => outcomes.filter(test).length;
  const summary: CalibrationSummary = {
    generator: options.generator,
    market: options.market,
    campaigns: options.campaigns,
    anyLead: proportion(count(({ nullLeads }) => nullLeads > 0), options.campaigns),
    leg1FalseConfirmation: proportion(count(({ leg1FalseConfirmation }) => leg1FalseConfirmation), options.campaigns),
    bothFalseConfirmation: proportion(count(({ bothFalseConfirmation }) => bothFalseConfirmation), options.campaigns),
  };
  if (options.generator === "adversarial") {
    summary.adversarialConfirmed = proportion(count(({ adversarialConfirmed }) => adversarialConfirmed), options.campaigns);
  }
  if (options.generator === "planted") {
    const trials = outcomes.reduce((sum, { plantedTrials }) => sum + plantedTrials, 0);
    summary.plantedSharpe = options.plantedSharpe;
    summary.plantedLead = proportion(outcomes.reduce((sum, { plantedLeads }) => sum + plantedLeads, 0), trials);
    summary.plantedConfirmed = proportion(outcomes.reduce((sum, { plantedConfirmed }) => sum + plantedConfirmed, 0), trials);
  }
  const nullP = outcomes.flatMap(({ firstNullP }) => (firstNullP === undefined ? [] : [firstNullP]));
  if (options.generator === "real-blocks" || options.generator === "factor-garch") {
    summary.bootstrapUniformity = { ...ksUniform(nullP), values: nullP.length };
  }
  return summary;
}

export interface CalibrationVerdict {
  check: string;
  pass: boolean;
  detail: string;
}

/** Section 6.9's pass rules on a set of summaries. */
export function judgeCalibration(summaries: readonly CalibrationSummary[], rules = LINA_RULES_V1): CalibrationVerdict[] {
  const verdicts: CalibrationVerdict[] = [];
  for (const summary of summaries) {
    const name = `${summary.generator} ${summary.market}`;
    if (summary.generator !== "planted") {
      const { high } = summary.leg1FalseConfirmation;
      verdicts.push({ check: `Leg 1 false confirmation, ${name}`, pass: high <= rules.alpha.campaign, detail: `upper bound ${high.toFixed(4)}, at most ${rules.alpha.campaign}` });
    }
    if (summary.generator === "real-blocks" || summary.generator === "factor-garch") {
      const { high } = summary.anyLead;
      verdicts.push({ check: `Screen null passage, ${name}`, pass: high <= rules.screen.nullPassageUpperBound, detail: `upper bound ${high.toFixed(4)}, at most ${rules.screen.nullPassageUpperBound}` });
      const ks = summary.bootstrapUniformity!;
      verdicts.push({ check: `Bootstrap uniformity, ${name}`, pass: ks.p > 0.01, detail: `KS p ${ks.p.toFixed(4)} over ${ks.values} null p-values, above 0.01` });
    }
  }
  return verdicts;
}
