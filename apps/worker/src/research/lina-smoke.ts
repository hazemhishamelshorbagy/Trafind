/**
 * What: Lina's smoke batch (phase C4): reads the committed campaign file and smoke plan,
 * pre-screens each hypothesis, registers and runs it exactly once through the journal and the
 * database ledger, measures it on its portion A, screens the batch (Holm at the batch level and
 * the lead guards), checks the invariants and writes the report.
 *   pnpm research:lina-smoke
 * Why: Revision 5, section 14: one batch of 12 hypotheses, 12 executions, 60 minutes and no data
 * requests, inside a real campaign, before the autonomous loop. Its leads are candidates, never
 * evidence; it confirms nothing and spends no alpha.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, relative } from "node:path";
import {
  behaviourSpecId,
  campaignSeed,
  canonicalBehaviourSpec,
  checkInvariants,
  DISCOVERY_BLOCKS,
  findMeasurementBlock,
  Journal,
  leadGuards,
  leg2,
  LINA_RULES,
  LinaRecorder,
  measureBehaviourSpec,
  preScreen,
  screenBatch,
  specEventCounter,
  splitRoot,
  unitKey,
  validateCampaign,
  type BehaviourSpec,
  type CampaignAlpha,
  type CampaignFile,
  type DataUnit,
  type EarlierHypothesis,
  type EventCounter,
  type EventDay,
  type LedgerStore,
  type PreScreenResult,
  type ResultStore,
  type RootSplit,
  type SpecSeries,
} from "@trafind/trading-core";
import { FileJournalStorage, FileResultStore, linaJournalPath, linaResultsDir } from "./lina-journal-file.js";
import { REPO_ROOT, RESULTS_ROOT } from "./paths.js";

export const CAMPAIGNS_DIR = join(REPO_ROOT, "apps/worker/research-campaigns");

export interface SmokeHypothesis {
  id: string;
  name: string;
  spec: BehaviourSpec;
}

export interface SmokePlan {
  version: 1;
  campaign: string;
  batch: string;
  kind: "SMOKE";
  proposer: string;
  approvedOn: string;
  approvedBy: "USER";
  limits: { trials: number; executions: number; runtimeMinutes: number; dataRequests: number; estimateMinutesPerRun: number };
  data: { universe: string; description: string; period: { start: string; end: string }; portion: "A" };
  hypotheses: SmokeHypothesis[];
}

const MARKET_OF = { FUTURES: "USD_M_FUTURES", SPOT: "SPOT" } as const;

/** Every reason the plan may not run under this campaign, or none. */
export function validateSmokePlan(plan: SmokePlan, campaign: CampaignFile, rules = LINA_RULES): string[] {
  const problems: string[] = [];
  if (plan.kind !== "SMOKE" || plan.version !== 1) problems.push("the plan is not a version 1 smoke plan");
  if (plan.campaign !== campaign.id) problems.push(`the plan names campaign ${plan.campaign}, not ${campaign.id}`);
  if (plan.approvedBy !== "USER" || !/^\d{4}-\d{2}-\d{2}$/.test(plan.approvedOn)) problems.push("the user approves the plan, with a date");
  if (plan.hypotheses.length > campaign.maxBatchSize) problems.push(`a batch holds at most ${campaign.maxBatchSize} hypotheses`);
  if (plan.hypotheses.length > campaign.limits.trials) problems.push("the batch needs more trials than the campaign allows");
  if (plan.limits.dataRequests !== 0 || campaign.limits.dataRequests !== 0) problems.push("a smoke batch makes no data requests");
  if (plan.limits.estimateMinutesPerRun * plan.hypotheses.length > campaign.limits.runtimeMinutes) problems.push("the runs' estimates exceed the runtime limit");
  if (new Set(plan.hypotheses.map(({ id }) => id)).size !== plan.hypotheses.length) problems.push("two hypotheses share an id");
  for (const { id, name, spec } of plan.hypotheses) {
    if (behaviourSpecId(spec) !== id) problems.push(`${name}: its id is not the id of its spec`);
    if (spec.market !== MARKET_OF[campaign.market]) problems.push(`${name}: market ${spec.market} is not the campaign's`);
    if (!("universe" in spec.scope) || spec.scope.universe !== plan.data.universe) problems.push(`${name}: scope is not the plan's universe`);
    const block = findMeasurementBlock(spec.measurement.id);
    if (!block || JSON.stringify(block) !== JSON.stringify(spec.measurement)) problems.push(`${name}: its measurement block is not the frozen ${spec.measurement.id}`);
    if (spec.measurement.rulesVersion !== rules.version) problems.push(`${name}: measured under ${spec.measurement.rulesVersion}, not ${rules.version}`);
  }
  return problems;
}

/** The discovery block holding a time, or undefined outside the discovery history. */
export function blockOf(time: number): number | undefined {
  const day = new Date(time).toISOString().slice(0, 10);
  const index = DISCOVERY_BLOCKS.findIndex(({ start, end }) => day >= start && day < end);
  return index < 0 ? undefined : index;
}

/** One block of the point-in-time universe: its coins, with warm-up candles before the block. */
export interface BlockPanel {
  block: number;
  series: SpecSeries[];
}

/** Units of a market-wide hypothesis: block and symbol of the block's universe. */
export function unitsByBlock(panels: readonly BlockPanel[]): Record<number, string[]> {
  return Object.fromEntries(panels.map(({ block, series }) => [block, series.map(({ symbol }) => symbol)]));
}

/** Events counted across blocks; a signal counts only inside its own block's dates. */
export function panelEventCounter(spec: BehaviourSpec, panels: readonly BlockPanel[]): EventCounter {
  const counters = panels.map(({ block, series }) =>
    specEventCounter(spec, series, (symbol, time) => (blockOf(time) === block ? unitKey(block, symbol) : undefined)),
  );
  return {
    // Blocks do not share days, so their distinct days add up.
    eventDays: (units) => counters.reduce((sum, counter) => sum + counter.eventDays(units), 0),
    eventSet: () => new Set(counters.flatMap((counter) => [...counter.eventSet()])),
  };
}

export interface MeasuredContent {
  id: string;
  /** Days of portion A in time order. */
  days: EventDay[];
  events: number;
  liquidated: number;
  /** Mean d in each of the eight blocks; 0 for a block with no event-day. */
  blockMeans: number[];
  unitsMeasured: number;
}

/**
 * Measures a root on its portion A: in each block only the A coins form the panel, so nothing of
 * portion B (prices, ranks or baseline) enters the result.
 */
export function measureOnPortion(spec: BehaviourSpec, panels: readonly BlockPanel[], units: ReadonlySet<DataUnit>): MeasuredContent {
  const days: EventDay[] = [];
  let events = 0;
  let liquidated = 0;
  const blockMeans = DISCOVERY_BLOCKS.map(() => 0);
  for (const { block, series } of panels) {
    const chosen = series.filter(({ symbol }) => units.has(unitKey(block, symbol)));
    if (!chosen.length) continue;
    const measured = measureBehaviourSpec(spec, chosen, { period: DISCOVERY_BLOCKS[block] });
    days.push(...measured.days);
    events += measured.events.length;
    liquidated += measured.events.filter((event) => event.liquidated).length;
    if (measured.days.length) blockMeans[block] = measured.days.reduce((sum, day) => sum + day.d, 0) / measured.days.length;
  }
  days.sort((a, b) => a.day.localeCompare(b.day));
  return { id: behaviourSpecId(spec), days, events, liquidated, blockMeans, unitsMeasured: units.size };
}

export interface ScreenedHypothesis {
  id: string;
  name: string;
  state: PreScreenResult["state"] | "FAILED";
  reasons: string[];
  eventDays?: number;
  meanD?: number;
  p?: number;
  guards?: string[];
  passedScreen?: boolean;
  lead?: boolean;
}

/** Holm at the batch level over every registered trial (failed ones at p = 1), then the guards. */
export function screenSmoke(
  rows: readonly ScreenedHypothesis[],
  measured: ReadonlyMap<string, MeasuredContent>,
  specs: ReadonlyMap<string, BehaviourSpec>,
  batchLevel: number,
  rules = LINA_RULES,
): ScreenedHypothesis[] {
  const trials = rows.filter(({ state }) => state === "READY" || state === "FAILED");
  const pValues = trials.map(({ id }) => {
    const content = measured.get(id);
    if (!content) return undefined;
    const { leg2: test } = specs.get(id)!.measurement;
    return leg2(content.days.map(({ d }) => d), test.blockDays, test.samples, test.seed);
  });
  const passed = screenBatch(pValues, batchLevel);
  return rows.map((row) => {
    const index = trials.indexOf(row);
    if (index < 0) return row;
    const content = measured.get(row.id);
    if (!content) return { ...row, state: "FAILED", p: 1, passedScreen: false, lead: false };
    const d = content.days.map((day) => day.d);
    const guards = leadGuards({ d, blockMeans: content.blockMeans, minEventDays: rules.discovery.minEventDays });
    return {
      ...row,
      eventDays: d.length,
      meanD: d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0,
      p: pValues[index],
      guards,
      passedScreen: passed[index],
      lead: passed[index] && guards.length === 0,
    };
  });
}

export interface SmokeReport {
  campaign: string;
  batch: string;
  rulesVersion: string;
  campaignCommit: string;
  seed: string;
  batchLevel: number;
  hypotheses: ScreenedHypothesis[];
  registered: number;
  leads: number;
  budget: { trials: number; executions: number; runtimeMinutes: number; limits: SmokePlan["limits"]; overdrawn: boolean };
  journal: { lines: number; tip: string };
  invariants: string[];
  dataRequests: 0;
}

export interface SmokeDeps {
  panels: BlockPanel[];
  ledger: LedgerStore;
  journal: Journal;
  results: ResultStore;
  holder: string;
  now: () => number;
  log: (message: string) => void;
}

/** The whole batch; repeating it after a crash registers and runs nothing twice. */
export async function runSmoke(plan: SmokePlan, campaign: CampaignFile, campaignCommit: string, deps: SmokeDeps, rules = LINA_RULES): Promise<SmokeReport> {
  const seed = campaignSeed(campaign.id, campaignCommit);
  const recorder = new LinaRecorder({ journal: deps.journal, ledger: deps.ledger, results: deps.results }, deps.holder);
  await recorder.start(deps.now());
  const units = unitsByBlock(deps.panels);
  const sample: SpecSeries[] = deps.panels.at(-1)!.series.slice(0, 3).map((series) => ({ ...series, candles: series.candles.slice(0, 1500) }));
  const earlier: EarlierHypothesis[] = [];
  const rows: ScreenedHypothesis[] = [];
  const splits = new Map<string, RootSplit>();
  const specs = new Map(plan.hypotheses.map(({ id, spec }) => [id, spec]));

  for (const { id, name, spec } of plan.hypotheses) {
    const split = splitRoot(seed, id, campaign.market, units);
    splits.set(id, split);
    const counter = panelEventCounter(spec, deps.panels);
    const result = preScreen({
      spec,
      lineage: { kind: "root", roots: [{ split, measured: false }], measuredByLineage: new Set(), parents: [] },
      earlier,
      missingData: (candidate) => (JSON.stringify(candidate.factors).includes('"oi_change"') ? ["open interest is not in the cached universe"] : []),
      sample,
      events: () => counter,
      directionClosed: () => false,
      minEventDays: rules.discovery.minEventDays,
    });
    earlier.push({ id, spec, events: counter.eventSet() });
    rows.push({ id, name, state: result.state, reasons: result.reasons, eventDays: result.eventDays });
    deps.log(`${id} ${result.state} ${result.eventDays ?? ""} ${result.reasons.join("; ")}`);
    if (result.state !== "READY") continue;
    await recorder.register(id, {
      batch: plan.batch,
      name,
      proposer: plan.proposer,
      spec: JSON.parse(canonicalBehaviourSpec(spec)),
      kind: "root",
      split: { hash: split.hash, a: split.a.length, b: split.b.length },
      eventDaysOnA: result.eventDays,
      informationDate: DISCOVERY_BLOCKS.at(-1)!.end,
    });
  }

  for (const row of rows.filter(({ state }) => state === "READY")) {
    const outcome = await recorder.run(
      row.id,
      () => {
        const started = deps.now();
        const content = measureOnPortion(specs.get(row.id)!, deps.panels, new Set(splits.get(row.id)!.a));
        return { content: JSON.stringify(content), minutes: Math.max(0.01, (deps.now() - started) / 60_000) };
      },
      plan.limits.estimateMinutesPerRun,
    );
    deps.log(`${row.id} run ${outcome}`);
    if (outcome === "FAILED_BUDGET" || outcome === "FAILED_ERROR") row.state = "FAILED";
  }

  const lines = deps.journal.lines();
  const measured = new Map<string, MeasuredContent>();
  for (const line of lines.filter(({ type }) => type === "RUN_FINISHED")) {
    const [, id, run] = line.key.split(":");
    const content = deps.results.read(id, Number(run));
    if (content) measured.set(id, JSON.parse(content) as MeasuredContent);
  }
  const screened = screenSmoke(rows, measured, specs, campaign.batchLevel, rules);
  const state = await deps.ledger.read();
  const settled = (kind: string) =>
    Object.values(state.reservations).filter((r) => r.kind === kind && r.status === "SETTLED").reduce((sum, r) => sum + (r.settled ?? 0), 0);
  return {
    campaign: campaign.id,
    batch: plan.batch,
    rulesVersion: rules.version,
    campaignCommit,
    seed,
    batchLevel: campaign.batchLevel,
    hypotheses: screened,
    registered: lines.filter(({ type }) => type === "REG").length,
    leads: screened.filter(({ lead }) => lead).length,
    budget: { trials: settled("trials"), executions: settled("executions"), runtimeMinutes: settled("runtime"), limits: plan.limits, overdrawn: state.overdrawn },
    journal: { lines: lines.length, tip: lines.at(-1)?.hash ?? "" },
    invariants: checkInvariants(lines, state),
    dataRequests: 0,
  };
}

const pct = (value: number | undefined) => (value === undefined ? "" : `${(value * 100).toFixed(3)}%`);

export function smokeMarkdown(report: SmokeReport): string {
  return [
    `# Lina smoke batch ${report.batch}`,
    "",
    `Campaign ${report.campaign} (commit ${report.campaignCommit}), rules ${report.rulesVersion}, batch level ${report.batchLevel}.`,
    "A lead is a candidate, never evidence: only a confirmation round on a holdout can confirm a behaviour.",
    "",
    `Registered ${report.registered}; leads ${report.leads}. Budget used: ${report.budget.trials} of ${report.budget.limits.trials} trials, ${report.budget.executions} of ${report.budget.limits.executions} executions, ${report.budget.runtimeMinutes.toFixed(2)} of ${report.budget.limits.runtimeMinutes} minutes, 0 data requests${report.budget.overdrawn ? "; OVERDRAWN" : ""}.`,
    `Journal: ${report.journal.lines} lines, tip ${report.journal.tip.slice(0, 16)}. Invariants: ${report.invariants.length ? report.invariants.join("; ") : "all hold"}.`,
    "",
    "| Hypothesis | Name | State | Event-days on A | Mean d | p (Leg 2) | Screen | Guards failed | Lead |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.hypotheses.map((h) =>
      `| ${h.id} | ${h.name} | ${h.state} | ${h.eventDays ?? ""} | ${pct(h.meanD)} | ${h.p === undefined ? "" : h.p.toFixed(4)} | ${h.passedScreen === undefined ? "" : h.passedScreen ? "passed" : "no"} | ${(h.guards ?? h.reasons).join("; ")} | ${h.lead ? "LEAD" : ""} |`,
    ),
    "",
  ].join("\n");
}

/** Commit that added a committed, unchanged file. */
function addedIn(file: string): string {
  const path = relative(REPO_ROOT, file);
  const dirty = execFileSync("git", ["status", "--porcelain", "--", path], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  const added = execFileSync("git", ["log", "--diff-filter=A", "--format=%H", "--", path], { cwd: REPO_ROOT, encoding: "utf8" }).trim().split("\n").filter(Boolean);
  if (dirty || !added.length) throw new Error(`${path} must be committed, unchanged, before the batch runs`);
  return added.at(-1)!;
}

async function main() {
  const campaignFile = join(CAMPAIGNS_DIR, "c-futures-1.json");
  const planFile = join(CAMPAIGNS_DIR, "c-futures-1-smoke.json");
  const campaign = JSON.parse(readFileSync(campaignFile, "utf8")) as CampaignFile;
  const plan = JSON.parse(readFileSync(planFile, "utf8")) as SmokePlan;
  const earlier: CampaignAlpha[] = readdirSync(CAMPAIGNS_DIR)
    .filter((name) => /^c-(spot|futures)-\d+\.json$/.test(name) && name !== "c-futures-1.json")
    .map((name) => JSON.parse(readFileSync(join(CAMPAIGNS_DIR, name), "utf8")) as CampaignAlpha);
  const problems = [...validateCampaign(campaign, earlier), ...validateSmokePlan(plan, campaign)];
  if (problems.length) throw new Error(`the batch may not run: ${problems.join("; ")}`);
  const campaignCommit = addedIn(campaignFile);
  addedIn(planFile);

  const { loadFuturesBlocks } = await import("./universe.js");
  const { DatabaseLedger } = await import("./lina-ledger-db.js");
  const { prisma } = await import("@trafind/database");
  const markets = loadFuturesBlocks(plan.data.period);
  const panels: BlockPanel[] = markets.map((block, index) => ({
    block: index,
    series: block.map((market) => ({
      symbol: market.symbol,
      candles: market.candles,
      funding: [...market.fundingRates.entries()].sort(([a], [b]) => a - b),
    })),
  }));
  if (panels.length !== DISCOVERY_BLOCKS.length) throw new Error("every discovery block must be loaded");

  const ledger = new DatabaseLedger(campaign.id);
  await ledger.open({ trials: campaign.limits.trials, executions: campaign.limits.executions, runtime: campaign.limits.runtimeMinutes });
  try {
    const report = await runSmoke(plan, campaign, campaignCommit, {
      panels,
      ledger,
      journal: new Journal(new FileJournalStorage(linaJournalPath(campaign.id))),
      results: new FileResultStore(linaResultsDir(campaign.id)),
      holder: `lina-smoke@${hostname()}`,
      now: () => Date.now(),
      log: (message) => console.log(message),
    });
    const folder = join(RESULTS_ROOT, "lina-c4");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "report.json"), `${JSON.stringify(report, null, 1)}\n`);
    writeFileSync(join(folder, "report.md"), smokeMarkdown(report));
    console.log(`registered ${report.registered}, leads ${report.leads}, invariants ${report.invariants.length ? report.invariants.join("; ") : "hold"}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("lina-smoke.ts")) await main();
