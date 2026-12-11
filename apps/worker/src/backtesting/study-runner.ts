/**
 * What: Runs a registered study through the shared research pipeline: checks the spec, the
 * candidate register, the data ledger and the lock; loads and checks the data; runs every
 * candidate and neighbour (strategies through the trading engine, behaviours as events) at
 * no, normal and double costs; and decides ACCEPT, REJECT or INCONCLUSIVE by the spec's rules.
 * Why: Each study used to re-implement its loop, report and verdict. One pipeline makes
 * every family's results comparable and its rules enforced by code (docs/research-framework.md).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  blockBootstrap,
  decideCandidate,
  deflatedSharpe,
  describeReturns,
  holmAdjust,
  measureBehaviour,
  runBacktestEngine,
  nullSharpeSpread,
  signalOnly,
  summarizeBehaviour,
  TAKER_FEE_RATES,
  summarizeSample,
  validateStudySpec,
  type BacktestConfig,
  type Behaviour,
  type BehaviourPeriodReport,
  type BehaviourSeries,
  type Candle,
  type CandidateDecision,
  type CandidateEvidence,
  type RoundTripCosts,
  type Strategy,
  type StudyDecision,
  type StudyPeriod,
  type StudySpec,
  type ResearchMarket,
} from "@trafind/trading-core";
import { isRegistered, trialCount } from "../research/candidates.js";
import { seenMonths, type LedgerEntry } from "../research/data-ledger.js";
import { saveStudyResults, type StudyRun } from "./study-results.js";
import { prepareLock, saveLock, sha256, type GitAccess } from "./study-lock.js";
import { DOUBLE, NORMAL, type Market } from "./study-tools.js";

interface StudyBase {
  spec: StudySpec;
  /** Repository-relative path of the file that holds the spec. */
  specFile: string;
}

export interface StrategyStudy<M extends Market = Market> extends StudyBase {
  type: "strategy";
  /**
   * The coins, each with its own account. Give groups (blocks) when the coins change during the
   * period; each group's accounts start fresh, and its results are added to the others'.
   */
  load(period: StudyPeriod): Promise<M[] | M[][]>;
  /** Every candidate and neighbour, by name. */
  strategies: Record<string, (market: M) => Strategy>;
  /** Defaults to the costs of the spec's market with no, normal and double fees and slippage. */
  costs?: Record<CostLevel, BacktestConfig>;
  /**
   * A candidate's own neighbours, themselves candidates (a grid point's points one step away).
   * Omitted, every candidate is judged against the spec's neighbours.
   */
  neighboursOf?: (candidate: string) => string[];
}

export interface BehaviourStudy extends StudyBase {
  type: "behaviour";
  load(period: StudyPeriod): Promise<BehaviourSeries[]>;
  /** Every candidate and neighbour; names match the spec. */
  behaviours: Behaviour[];
  costs: RoundTripCosts;
}

export type StudyDefinition = StrategyStudy<any> | BehaviourStudy;
export type CostLevel = "none" | "normal" | "double";

export interface RunStudyOptions {
  period: "development" | "hidden";
  git: GitAccess;
  /** Committed results: research-results/<id>. */
  resultsRoot: string;
  /** Large files (trades, events): .study-cache/<id>. */
  cacheRoot: string;
  /** Repository-relative path of the candidate register. */
  registerFile: string;
  ledger?: readonly LedgerEntry[];
  /** Directory the repository-relative paths start from; defaults to the working directory. */
  repoRoot?: string;
}

export interface StudyOutcome {
  study: string;
  period: "development" | "hidden";
  decision: StudyDecision;
  candidates: Record<string, CandidateDecision & { evidence: CandidateEvidence }>;
  dataIssues: string[];
}

const DAY = 86_400_000;
const SPOT_NORMAL: BacktestConfig = { ...NORMAL, feeRate: TAKER_FEE_RATES.SPOT };
/** Spot: the Spot taker fee, the same slippage; no funding. */
export const SPOT_COSTS: Record<CostLevel, BacktestConfig> = {
  none: { ...SPOT_NORMAL, feeRate: 0, slippageRate: 0 },
  normal: SPOT_NORMAL,
  double: { ...SPOT_NORMAL, feeRate: SPOT_NORMAL.feeRate * 2, slippageRate: SPOT_NORMAL.slippageRate * 2 },
};

export const FUTURES_COSTS: Record<CostLevel, BacktestConfig> = {
  none: { ...NORMAL, feeRate: 0, slippageRate: 0 },
  normal: NORMAL,
  double: DOUBLE,
};

/** Problems with consecutive candles: order, spacing, prices and the OHLC range. */
export function checkCandles(label: string, candles: readonly Candle[]): string[] {
  const issues: string[] = [];
  const step = candles.length > 1 ? candles[1].openTime.getTime() - candles[0].openTime.getTime() : 0;
  candles.forEach((candle, index) => {
    if (index && candle.openTime.getTime() - candles[index - 1].openTime.getTime() !== step) {
      issues.push(`${label}: gap or misplaced candle at ${candle.openTime.toISOString()}`);
    }
    if (!(candle.low > 0) || candle.high < Math.max(candle.open, candle.close) || candle.low > Math.min(candle.open, candle.close)) {
      issues.push(`${label}: impossible prices at ${candle.openTime.toISOString()}`);
    }
    if (!(candle.volume >= 0)) issues.push(`${label}: negative volume at ${candle.openTime.toISOString()}`);
  });
  return issues.slice(0, 20);
}

/** Daily returns of an hourly (or finer) equity series: the last value of each UTC day. */
export function dailyReturns(times: readonly Date[], equity: readonly number[]): number[] {
  const closes: number[] = [];
  let lastDay = -1;
  times.forEach((time, index) => {
    const day = Math.floor(time.getTime() / DAY);
    if (day !== lastDay) closes.push(equity[index]);
    else closes[closes.length - 1] = equity[index];
    lastDay = day;
  });
  return closes.slice(1).map((value, index) => value / closes[index] - 1);
}

/**
 * Runs each coin's account through the trading engine and adds the accounts of a group up by
 * time. A coin whose candles end early (a stopped contract) keeps its last equity.
 */
export function runGroups(
  groups: readonly Market[][],
  strategy: (market: Market) => Strategy,
  config: BacktestConfig,
  market: ResearchMarket = "USD_M_FUTURES",
) {
  const spotOnly = market === "SPOT";
  const trades: StudyRun["trades"] = [];
  const returns: number[] = [];
  let profit = 0;
  for (const markets of groups) {
    const curves = markets.map((coin) => {
      const result = runBacktestEngine({
        candles: coin.candles,
        warmupCandles: coin.warmupCandles,
        strategy: strategy(coin),
        config,
        rules: coin.rules,
        // Spot: no funding, the traded candles are the strategy's own, and a short is never opened.
        ...(spotOnly ? {} : { futures: { fundingRates: coin.fundingRates, executionCandles: coin.hourly } }),
      });
      for (const trade of result.trades) {
        trades.push({
          pnl: trade.pnl, side: trade.side, symbol: coin.symbol,
          entryTime: trade.entryTime.toISOString(), exitTime: trade.exitTime.toISOString(),
        });
      }
      return new Map(result.equityCurve.map(({ time, equity }) => [time.getTime(), equity]));
    });
    const times = [...new Set(curves.flatMap((curve) => [...curve.keys()]))].sort((a, b) => a - b);
    const last = curves.map(() => config.initialCapital);
    const combined = times.map((time) =>
      curves.reduce((sum, curve, index) => sum + (last[index] = curve.get(time) ?? last[index]), 0),
    );
    if (combined.length) {
      profit += combined[combined.length - 1] - markets.length * config.initialCapital;
      returns.push(...dailyReturns(times.map((time) => new Date(time)), [markets.length * config.initialCapital, ...combined].slice(1)));
    }
  }
  return { trades, dailyReturns: returns, profit };
}

function studyDecision(decisions: CandidateDecision[]): StudyDecision {
  if (decisions.some(({ decision }) => decision === "ACCEPT")) return "ACCEPT";
  if (decisions.every(({ decision }) => decision === "REJECT")) return "REJECT";
  return "INCONCLUSIVE";
}

function checkDefinition(definition: StudyDefinition, options: RunStudyOptions) {
  const { spec } = definition;
  const problems = validateStudySpec(spec);
  if (problems.length) throw new Error(`Invalid spec: ${problems.join("; ")}`);
  const names = definition.type === "strategy" ? Object.keys(definition.strategies) : definition.behaviours.map(({ name }) => name);
  const expected = [...spec.candidates, ...spec.neighbours];
  if (names.length !== expected.length || expected.some((name) => !names.includes(name))) {
    throw new Error(`The study must define exactly its candidates and neighbours: ${expected.join(", ")}`);
  }
  if (definition.type === "strategy" && definition.neighboursOf) {
    for (const name of spec.candidates) {
      const own = definition.neighboursOf(name);
      // No neighbour would pass the neighbour rule without a test.
      if (!own.length || own.some((neighbour) => neighbour === name || !names.includes(neighbour))) {
        throw new Error(`${name} needs at least one neighbour among the study's strategies`);
      }
    }
  }
  const missing = spec.candidates.filter((name) => !isRegistered(spec.id, name));
  if (missing.length) throw new Error(`Register these candidates in research/candidates.ts first: ${missing.join(", ")}`);
  const period = spec.periods[options.period];
  if (!period) throw new Error(`The spec has no ${options.period} period`);
  if (spec.kind === "CONFIRMATORY") {
    const seen = seenMonths(spec.market, period, spec.id, options.ledger);
    if (seen.length) throw new Error(`A confirmatory study needs unseen data; already used: ${seen.join(", ")}`);
  }
  return period;
}

export async function runStudy(definition: StudyDefinition, options: RunStudyOptions): Promise<StudyOutcome> {
  const period = checkDefinition(definition, options);
  const { spec } = definition;
  const resultsDirectory = join(options.resultsRoot, spec.id);
  const cacheDirectory = join(options.cacheRoot, spec.id);
  const lock = prepareLock({
    study: spec.id,
    specFile: definition.specFile,
    registerFile: options.registerFile,
    resultsDirectory,
    period: options.period,
    git: options.git,
    repoRoot: options.repoRoot,
  });
  let outcome: StudyOutcome;
  try {
    outcome = definition.type === "strategy"
      ? await runStrategies(definition, period, options.period, resultsDirectory, cacheDirectory)
      : await runBehaviours(definition, period, options.period, resultsDirectory, cacheDirectory);
  } catch (error) {
    // A run that fails is kept too: its attempt in the lock, its error beside it. Its
    // candidates stay registered and counted.
    saveLock(resultsDirectory, lock);
    writeFileSync(
      join(resultsDirectory, `failure-${options.period}.json`),
      JSON.stringify({ study: spec.id, period: options.period, specSha256: lock.specSha256, at: lock.runs.at(-1)!.at, error: error instanceof Error ? error.message : String(error) }, null, 1),
    );
    throw error;
  }
  saveLock(resultsDirectory, lock);
  mkdirSync(resultsDirectory, { recursive: true });
  writeFileSync(
    join(resultsDirectory, `decision-${options.period}.json`),
    JSON.stringify({ ...outcome, family: spec.family, kind: spec.kind, specSha256: lock.specSha256, period }, null, 1),
  );
  return outcome;
}

async function runStrategies(
  definition: StrategyStudy,
  period: StudyPeriod,
  periodName: "development" | "hidden",
  resultsDirectory: string,
  cacheDirectory: string,
): Promise<StudyOutcome> {
  const { spec } = definition;
  const loaded = await definition.load(period);
  const groups = (loaded.length && Array.isArray(loaded[0]) ? loaded : [loaded]) as Market[][];
  const dataIssues = groups.flat().flatMap((market) => checkCandles(market.symbol, market.candles.slice(market.warmupCandles)));
  const costs = definition.costs ?? (spec.market === "SPOT" ? SPOT_COSTS : FUTURES_COSTS);
  const runs: StudyRun[] = [];
  const profit: Record<string, number> = {};
  for (const name of [...spec.candidates, ...spec.neighbours]) {
    for (const level of ["none", "normal", "double"] as const) {
      for (const kind of ["account", "signal"] as const) {
        const config = kind === "signal" ? signalOnly(costs[level]) : costs[level];
        const result = runGroups(groups, definition.strategies[name], config, spec.market);
        runs.push({ candidate: name, period: periodName, costs: level, run: kind, trades: result.trades, dailyReturns: result.dailyReturns });
        profit[`${name}/${level}/${kind}`] = result.profit;
      }
    }
  }
  const reports = saveStudyResults(resultsDirectory, spec.id, runs, {
    neighbours: spec.neighbours,
    tradesDirectory: cacheDirectory,
    suffix: `-${periodName}`,
  });
  const find = (name: string, kind: "account" | "signal") =>
    reports.find((report) => report.candidate === name && report.costs === "double" && report.run === kind)!;
  const run = (name: string) => runs.find((one) => one.candidate === name && one.costs === "double" && one.run === "account")!;
  const holm = holmAdjust(spec.candidates.map((name) => summarizeSample(run(name).dailyReturns).p));
  const candidates: StudyOutcome["candidates"] = {};
  spec.candidates.forEach((name, index) => {
    const account = find(name, "account");
    const evidence: CandidateEvidence = {
      sample: account.metrics.all.trades,
      netDouble: profit[`${name}/double/account`],
      signalNetDouble: profit[`${name}/double/signal`],
      deflatedSharpe: account.deflatedSharpe,
      holmP: holm[index],
      noProfitShare: blockBootstrap(run(name).dailyReturns).noProfitShare,
      neighbours: (definition.neighboursOf?.(name) ?? spec.neighbours).map((neighbour) => profit[`${neighbour}/double/account`]),
      withoutBestFive: account.metrics.all.withoutBestFive,
      dataComplete: dataIssues.length === 0,
    };
    candidates[name] = { ...decideCandidate(spec, evidence), evidence };
  });
  return {
    study: spec.id,
    period: periodName,
    decision: studyDecision(Object.values(candidates)),
    candidates,
    dataIssues,
  };
}

async function runBehaviours(
  definition: BehaviourStudy,
  period: StudyPeriod,
  periodName: "development" | "hidden",
  resultsDirectory: string,
  cacheDirectory: string,
): Promise<StudyOutcome> {
  const { spec } = definition;
  const series = await definition.load(period);
  const dataIssues = series.flatMap(({ symbol, candles }) => checkCandles(symbol, candles));
  const summaries: Record<string, BehaviourPeriodReport> = {};
  const events: Record<string, ReturnType<typeof measureBehaviour>> = {};
  for (const behaviour of definition.behaviours) {
    events[behaviour.name] = measureBehaviour(behaviour, series);
    summaries[behaviour.name] = summarizeBehaviour(events[behaviour.name], definition.costs, period);
  }
  const daily = (name: string) => summaries[name].dailyNetDouble;
  const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const sharpes = spec.candidates.flatMap((name) => {
    try {
      return [describeReturns(daily(name)).sharpe];
    } catch {
      return [];
    }
  });
  const observed = sharpes.length > 1
    ? Math.sqrt(sharpes.reduce((a, s) => a + (s - total(sharpes) / sharpes.length) ** 2, 0) / (sharpes.length - 1))
    : 0;
  const days = spec.candidates.map((name) => daily(name).length).sort((x, y) => x - y)[spec.candidates.length >> 1];
  const spread = Math.max(observed, days >= 2 ? nullSharpeSpread(days) : 0);
  const holm = holmAdjust(spec.candidates.map((name) => summaries[name].netDouble.p));
  const candidates: StudyOutcome["candidates"] = {};
  spec.candidates.forEach((name, index) => {
    const values = daily(name);
    let dsr: number | null = null;
    try {
      dsr = deflatedSharpe(describeReturns(values), trialCount(), spread);
    } catch {
      dsr = null;
    }
    const best = [...values].sort((a, b) => b - a).slice(0, 5).filter((value) => value > 0);
    const evidence: CandidateEvidence = {
      sample: summaries[name].days,
      netDouble: total(values),
      // A behaviour has no account limits, so the signal alone is the run itself.
      signalNetDouble: total(values),
      deflatedSharpe: dsr,
      holmP: holm[index],
      noProfitShare: blockBootstrap(values).noProfitShare,
      neighbours: spec.neighbours.map((neighbour) => total(daily(neighbour))),
      withoutBestFive: total(values) - total(best),
      dataComplete: dataIssues.length === 0,
    };
    candidates[name] = { ...decideCandidate(spec, evidence), evidence };
  });
  mkdirSync(resultsDirectory, { recursive: true });
  mkdirSync(cacheDirectory, { recursive: true });
  const eventsText = JSON.stringify(events);
  writeFileSync(join(cacheDirectory, `events-${periodName}.json`), eventsText);
  writeFileSync(
    join(resultsDirectory, `report-${periodName}.json`),
    JSON.stringify({ study: spec.id, trials: trialCount(), sharpeSpread: spread, eventsSha256: sha256(eventsText), summaries }, null, 1),
  );
  return { study: spec.id, period: periodName, decision: studyDecision(Object.values(candidates)), candidates, dataIssues };
}
