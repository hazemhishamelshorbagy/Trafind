/**
 * What: Lina's autonomous loop (phase C5a): batch after batch until a limit stops it, it proposes
 * (grid-v1 roots and mutation-v1 descendants of leads), shares the batch between directions,
 * pre-screens, registers and runs each hypothesis once through the journal and the ledger,
 * screens the batch, records its outcome and any direction it closes, and writes reports.
 *   pnpm research:lina-loop [--batches <n>]
 * Why: Revision 5, sections 10 and 12. Every step is keyed in the journal, so a crash or a repeat
 * registers and runs nothing twice; OVERDRAWN, the K batches and every budget limit stop it.
 * Leads are candidates, never evidence; the loop spends no alpha.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, relative } from "node:path";
import {
  batchCapacity,
  batchSlots,
  behaviourSpecId,
  campaignSeed,
  canonicalBehaviourSpec,
  checkInvariants,
  costFeedback,
  directionClosure,
  directionOf,
  DISCOVERY_BLOCKS,
  gridProposals,
  Journal,
  LINA_RULES,
  LinaRecorder,
  loopStop,
  mutationProposals,
  outcomeOf,
  preScreen,
  splitRoot,
  validateCampaign,
  validateLimitsFile,
  type BehaviourSpec,
  type CampaignAlpha,
  type CampaignFile,
  type CampaignLimitsFile,
  type DirectionBatch,
  type DirectionRecord,
  type EarlierHypothesis,
  type HypothesisOutcome,
  type HypothesisSummary,
  type JournalLine,
  type LedgerStore,
  type Proposal,
  type QuinnReport,
  type ResultStore,
  type RootRecord,
  type RootSplit,
  type SpecSeries,
} from "@trafind/trading-core";
import { FileJournalStorage, FileResultStore, linaJournalPath, linaResultsDir } from "./lina-journal-file.js";
import {
  CAMPAIGNS_DIR,
  measureOnPortion,
  panelEventCounter,
  screenSmoke,
  unitsByBlock,
  type BlockPanel,
  type MeasuredContent,
  type ScreenedHypothesis,
} from "./lina-smoke.js";
import { REPO_ROOT, RESULTS_ROOT } from "./paths.js";

/** One registered hypothesis, as the journal holds it. */
interface Registered {
  id: string;
  batch: string;
  name: string;
  proposer: string;
  spec: BehaviourSpec;
  kind: "root" | "descendant";
  roots: string[];
  direction: string;
  units: string[];
}

export interface BatchHypothesis {
  id: string;
  name: string;
  proposer: string;
  kind: string;
  direction: string;
  state: HypothesisOutcome;
  eventDays: number;
  meanExcess: number;
  p: number;
  guards: string[];
}

export interface BatchRecord {
  batch: string;
  hypotheses: BatchHypothesis[];
  directions: Record<string, DirectionBatch>;
  /** Every proposal examined for the batch, with its pre-screen state. */
  proposals: { id: string; name: string; proposer: string; direction: string; state: string; reasons: string[] }[];
}

export interface LoopBatchReport extends BatchRecord {
  closed: string[];
  budget: { trials: number; executions: number; runtimeMinutes: number; limits: { trials: number; executions: number; runtime: number } };
}

export interface LoopReport {
  campaign: string;
  batches: LoopBatchReport[];
  stoppedBecause: string;
  invariants: string[];
}

export interface LoopDeps {
  panels: BlockPanel[];
  ledger: LedgerStore;
  journal: Journal;
  results: ResultStore;
  holder: string;
  now: () => number;
  today: () => string;
  log: (message: string) => void;
  alert: (key: string, title: string, severity?: "info" | "warning" | "critical") => void;
}

export interface LoopOptions {
  campaignCommit: string;
  /** Proposals share these with the campaign's smoke plan. */
  base: { market: BehaviourSpec["market"]; scope: BehaviourSpec["scope"]; measurement: BehaviourSpec["measurement"] };
  estimateMinutes: number;
  /** At most this many batches in this run. */
  maxBatches: number;
  limits?: CampaignLimitsFile;
  /** Quinn's reports: cost and execution feedback lowers a direction's weight. */
  quinnReports?: readonly QuinnReport[];
}

/** The journal's registrations, oldest first. */
function registered(lines: readonly JournalLine[], seed: string, market: string, units: Record<number, string[]>): Registered[] {
  return lines
    .filter(({ type }) => type === "REG")
    .map(({ key, data }) => {
      const id = key.slice(4);
      const spec = data.spec as BehaviourSpec;
      const kind = (data.kind as Registered["kind"]) ?? "root";
      const roots = (data.roots as string[] | undefined) ?? [id];
      return {
        id,
        batch: String(data.batch),
        name: String(data.name),
        proposer: String(data.proposer),
        spec,
        kind,
        roots,
        direction: (data.direction as string | undefined) ?? directionOf(spec),
        // A smoke-batch root stored only its split's size: recompute its portion A.
        units: (data.units as string[] | undefined) ?? splitRoot(seed, id, market, units).a,
      };
    });
}

function batchRecords(lines: readonly JournalLine[]): BatchRecord[] {
  return lines.filter(({ type }) => type === "BATCH").map(({ data }) => data as unknown as BatchRecord);
}

/** Screens a finished batch: Holm over its trials (failed at p = 1), then the guards. */
function screenBatch(batch: string, regs: readonly Registered[], lines: readonly JournalLine[], results: ResultStore, batchLevel: number): BatchRecord {
  const measured = new Map<string, MeasuredContent>();
  for (const line of lines.filter(({ type }) => type === "RUN_FINISHED")) {
    const [, id, run] = line.key.split(":");
    const content = results.read(id, Number(run));
    if (content) measured.set(id, JSON.parse(content) as MeasuredContent);
  }
  const failed = new Set(lines.filter(({ type }) => type === "FAILED").map(({ key }) => key.slice(5)));
  const rows: ScreenedHypothesis[] = regs.map(({ id, name }) => ({ id, name, state: failed.has(id) ? "FAILED" : "READY", reasons: [] }));
  const screened = screenSmoke(rows, measured, new Map(regs.map(({ id, spec }) => [id, spec])), batchLevel);
  const hypotheses = screened.map((row, index): BatchHypothesis => {
    const reg = regs[index];
    const eventDays = row.eventDays ?? 0;
    return {
      id: reg.id,
      name: reg.name,
      proposer: reg.proposer,
      kind: reg.kind,
      direction: reg.direction,
      state: outcomeOf({ failed: row.state === "FAILED", lead: row.lead === true, eventDays }),
      eventDays,
      meanExcess: row.meanD ?? 0,
      p: row.p ?? 1,
      guards: row.guards ?? [],
    };
  });
  const directions: Record<string, DirectionBatch> = {};
  for (const h of hypotheses) {
    const entry = (directions[h.direction] ??= { registered: 0, leads: 0 });
    entry.registered++;
    if (h.state === "LEAD") entry.leads++;
  }
  return { batch, hypotheses, directions, proposals: [] };
}

const ended = (id: string, lines: readonly JournalLine[]) => lines.some(({ key }) => key === `fail:${id}` || key.startsWith(`fin:${id}:`));

/** The loop; repeating it after a crash registers and runs nothing twice. */
export async function runLoop(campaign: CampaignFile, deps: LoopDeps, options: LoopOptions, rules = LINA_RULES): Promise<LoopReport> {
  const seed = campaignSeed(campaign.id, options.campaignCommit);
  const recorder = new LinaRecorder(
    { journal: deps.journal, ledger: deps.ledger, results: deps.results, alert: (message) => deps.alert(`lina:${campaign.id}:recorder`, message, "warning") },
    deps.holder,
  );
  await recorder.start(deps.now());
  for (const [index, raise] of (options.limits?.raises ?? []).entries()) {
    const written = await recorder.raiseLimits(
      `limits:${index + 1}`,
      { trials: raise.trials, executions: raise.executions, runtime: raise.runtimeMinutes },
      { approvedBy: raise.approvedBy, approvedOn: raise.approvedOn, reason: raise.reason },
    );
    if (written === "WRITTEN") deps.log(`limits raised to ${raise.trials} trials, ${raise.executions} executions, ${raise.runtimeMinutes} minutes`);
  }
  const units = unitsByBlock(deps.panels);
  const sample: SpecSeries[] = deps.panels.at(-1)!.series.slice(0, 3).map((series) => ({ ...series, candles: series.candles.slice(0, 1500) }));
  const eventSets = new Map<string, ReadonlySet<string>>();
  const eventsOf = (spec: BehaviourSpec) => {
    const id = behaviourSpecId(spec);
    if (!eventSets.has(id)) eventSets.set(id, panelEventCounter(spec, deps.panels).eventSet());
    return eventSets.get(id)!;
  };
  const reports: LoopBatchReport[] = [];
  let stoppedBecause = `this run's ${options.maxBatches} batches are done`;

  const budget = async () => {
    const state = await deps.ledger.read();
    const settled = (kind: string) =>
      Object.values(state.reservations).filter((r) => r.kind === kind && r.status === "SETTLED").reduce((sum, r) => sum + (r.settled ?? 0), 0);
    return { trials: settled("trials"), executions: settled("executions"), runtimeMinutes: settled("runtime"), limits: { ...state.limits } };
  };

  /** Runs a batch's unfinished registrations, then records its outcome and any closure. */
  const finishBatch = async (batch: string, proposals: BatchRecord["proposals"]): Promise<LoopBatchReport | undefined> => {
    let lines = deps.journal.lines();
    if (lines.some(({ key }) => key === `batch:${batch}`)) return undefined;
    const regs = registered(lines, seed, campaign.market, units).filter((reg) => reg.batch === batch);
    for (const reg of regs) {
      if (ended(reg.id, lines)) continue;
      const outcome = await recorder.run(
        reg.id,
        () => {
          const started = deps.now();
          const content = measureOnPortion(reg.spec, deps.panels, new Set(reg.units));
          return { content: JSON.stringify(content), minutes: Math.max(0.01, (deps.now() - started) / 60_000) };
        },
        options.estimateMinutes,
      );
      deps.log(`${reg.id} run ${outcome}`);
    }
    lines = deps.journal.lines();
    const record = { ...screenBatch(batch, regs, lines, deps.results, campaign.batchLevel), proposals };
    await recorder.note(`batch:${batch}`, "BATCH", record as unknown as Record<string, unknown>);
    const leads = record.hypotheses.filter(({ state }) => state === "LEAD");
    if (leads.length) deps.alert(`lina:${batch}:leads`, `Lina ${batch}: ${leads.length} new lead(s), candidates only: ${leads.map(({ name }) => name).join("; ")}`, "info");
    // Closures, from every recorded batch of each direction this batch touched.
    lines = deps.journal.lines();
    const history = batchRecords(lines);
    const closedNow: string[] = [];
    for (const direction of Object.keys(record.directions)) {
      if (lines.some(({ type, data }) => type === "CLOSE" && data.direction === direction)) continue;
      const closure = directionClosure(direction, history.map((b) => b.directions[direction] ?? { registered: 0, leads: 0 }), deps.today(), rules);
      if (!closure) continue;
      await recorder.note(`close:${direction}:${batch}`, "CLOSE", closure as unknown as Record<string, unknown>);
      deps.alert(`lina:close:${direction}`, `Lina closed direction ${direction}: ${closure.reason}`, "info");
      closedNow.push(direction);
    }
    return { ...record, closed: closedNow, budget: await budget() };
  };

  // A batch begun before a crash is finished as it was planned; nothing more joins it.
  for (const batch of [...new Set(registered(deps.journal.lines(), seed, campaign.market, units).map((reg) => reg.batch))]) {
    const report = await finishBatch(batch, []);
    if (report) reports.push(report);
  }

  for (let done = 0; done < options.maxBatches; done++) {
    const lines = deps.journal.lines();
    const state = await deps.ledger.read();
    const invariants = checkInvariants(lines, state);
    if (invariants.length) {
      stoppedBecause = `an invariant failed: ${invariants[0]}`;
      deps.alert(`lina:${campaign.id}:invariants`, `Lina stopped: ${stoppedBecause}`, "critical");
      break;
    }
    const regs = registered(lines, seed, campaign.market, units);
    const history = batchRecords(lines);
    const batchesUsed = new Set(regs.map(({ batch }) => batch)).size;
    const stop = loopStop(state, batchesUsed, campaign.batches, options.estimateMinutes);
    if (stop) {
      stoppedBecause = stop;
      deps.alert(`lina:${campaign.id}:stopped`, `Lina stopped ${campaign.id}: ${stop}`, "warning");
      break;
    }
    const capacity = batchCapacity(state, campaign.maxBatchSize, options.estimateMinutes);
    const batch = `${campaign.id}-b${batchesUsed + 1}`;

    // Proposers see hypothesis-level summaries and specs only.
    const summaries: HypothesisSummary[] = history.flatMap(({ hypotheses }) =>
      hypotheses.map(({ id, state: s, direction, eventDays, meanExcess, p }) => ({ id, state: s, direction, eventDays, meanExcess, p })),
    );
    const byId = new Map(regs.map((reg) => [reg.id, reg]));
    const seen = new Set([...regs.map(({ id }) => id), ...history.flatMap(({ proposals }) => proposals.map(({ id }) => id))]);
    const closed = new Set(lines.filter(({ type }) => type === "CLOSE").map(({ data }) => String(data.direction)));
    const proposals = [...mutationProposals(summaries, byId), ...gridProposals(options.base)].filter((proposal) => !seen.has(behaviourSpecId(proposal.spec)));
    const proposalsPer = new Map<string, Proposal[]>();
    for (const proposal of proposals) {
      const direction = directionOf(proposal.spec);
      if (closed.has(direction)) continue;
      proposalsPer.set(direction, [...(proposalsPer.get(direction) ?? []), proposal]);
    }
    const records: DirectionRecord[] = [...proposalsPer.keys()].map((direction) => {
      const mine = summaries.filter((summary) => summary.direction === direction);
      return {
        direction,
        trials: mine.length,
        leads: mine.filter(({ state: s }) => s === "LEAD").length,
        inconclusive: mine.filter(({ state: s }) => s === "INCONCLUSIVE").length,
        rejected: mine.filter(({ state: s }) => s === "REJECTED").length,
        costFeedback: 0,
      };
    });
    const feedback = costFeedback(options.quinnReports ?? [], new Map(regs.map(({ id, spec }) => [id, spec])));
    for (const record of records) record.costFeedback = feedback.get(record.direction) ?? 0;
    const slots = batchSlots(records, new Map([...proposalsPer].map(([d, list]) => [d, list.length])), capacity);

    const examined: BatchRecord["proposals"] = [];
    const earlier: EarlierHypothesis[] = regs.map(({ id, spec }) => ({ id, spec, events: eventsOf(spec) }));
    for (const [direction, count] of [...slots].sort(([a], [b]) => a.localeCompare(b))) {
      let taken = 0;
      for (const proposal of proposalsPer.get(direction)!) {
        if (taken >= count) break;
        const id = behaviourSpecId(proposal.spec);
        const rootId = proposal.kind === "root" ? id : proposal.parent!;
        const split: RootSplit = splitRoot(seed, rootId, campaign.market, units);
        const lineageRegs = [...byId.values()].filter((reg) => reg.roots.includes(rootId));
        const root: RootRecord = {
          split,
          measured: lineageRegs.some((reg) => reg.id === rootId),
          retryUsedBy: lineageRegs.find((reg) => reg.kind === "descendant")?.id,
        };
        const parent = proposal.parent ? byId.get(proposal.parent) : undefined;
        const counter = panelEventCounter(proposal.spec, deps.panels);
        const result = preScreen({
          spec: proposal.spec,
          lineage: {
            kind: proposal.kind,
            roots: [root],
            measuredByLineage: new Set(lineageRegs.flatMap((reg) => reg.units)),
            parents: parent ? [parent.spec] : [],
            change: proposal.change,
          },
          earlier,
          missingData: (candidate) => (JSON.stringify(candidate.factors).includes('"oi_change"') ? ["open interest is not in the cached universe"] : []),
          sample,
          events: () => counter,
          directionClosed: (candidate) => closed.has(directionOf(candidate)),
          minEventDays: rules.discovery.minEventDays,
        });
        examined.push({ id, name: proposal.name, proposer: proposal.proposer, direction, state: result.state, reasons: result.reasons });
        deps.log(`${batch} ${id} ${proposal.name}: ${result.state} ${result.reasons.join("; ")}`);
        if (result.state !== "READY") continue;
        earlier.push({ id, spec: proposal.spec, events: counter.eventSet() });
        eventSets.set(id, counter.eventSet());
        await recorder.register(id, {
          batch,
          name: proposal.name,
          proposer: proposal.proposer,
          spec: JSON.parse(canonicalBehaviourSpec(proposal.spec)),
          kind: proposal.kind,
          roots: [rootId],
          parents: proposal.parent ? [proposal.parent] : [],
          ...(proposal.change ? { change: proposal.change } : {}),
          direction,
          units: result.units,
          ...(proposal.kind === "root" ? { split: { hash: split.hash, a: split.a.length, b: split.b.length } } : { usesRetryOf: result.usesRetryOf }),
          eventDaysOnAllowed: result.eventDays,
          informationDate: DISCOVERY_BLOCKS.at(-1)!.end,
        });
        byId.set(id, { id, batch, name: proposal.name, proposer: proposal.proposer, spec: proposal.spec, kind: proposal.kind, roots: [rootId], direction, units: result.units ?? [] });
        taken++;
      }
    }
    if (!examined.some(({ state: s }) => s === "READY")) {
      stoppedBecause = "no proposal passed the pre-screen";
      deps.alert(`lina:${campaign.id}:stopped`, `Lina stopped ${campaign.id}: ${stoppedBecause}`, "warning");
      break;
    }
    const report = await finishBatch(batch, examined);
    if (report) reports.push(report);
  }

  return { campaign: campaign.id, batches: reports, stoppedBecause, invariants: checkInvariants(deps.journal.lines(), await deps.ledger.read()) };
}

const pct = (value: number) => `${(value * 100).toFixed(3)}%`;

export function batchMarkdown(report: LoopBatchReport): string {
  const { budget } = report;
  return [
    `# Lina batch ${report.batch}`,
    "",
    "A lead is a candidate, never evidence: only a confirmation round on a holdout can confirm a behaviour.",
    "",
    `Budget after the batch: ${budget.trials} of ${budget.limits.trials} trials, ${budget.executions} of ${budget.limits.executions} executions, ${budget.runtimeMinutes.toFixed(2)} of ${budget.limits.runtime} minutes.`,
    report.closed.length ? `Directions closed: ${report.closed.join(", ")}.` : "No direction closed.",
    "",
    "| Hypothesis | Name | Proposer | Direction | State | Event-days | Mean d | p | Guards failed |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.hypotheses.map(
      (h) => `| ${h.id} | ${h.name} | ${h.proposer} | ${h.direction} | ${h.state} | ${h.eventDays} | ${pct(h.meanExcess)} | ${h.p.toFixed(4)} | ${h.guards.join("; ")} |`,
    ),
    "",
    report.proposals.length ? "## Proposals examined" : "",
    "",
    ...(report.proposals.length
      ? ["| Proposal | Name | Proposer | State | Reasons |", "| --- | --- | --- | --- | --- |", ...report.proposals.map((p) => `| ${p.id} | ${p.name} | ${p.proposer} | ${p.state} | ${p.reasons.join("; ")} |`)]
      : []),
    "",
  ].join("\n");
}

/** The campaign so far, from the journal alone. */
export function campaignMarkdown(campaign: string, lines: readonly JournalLine[], stoppedBecause: string): string {
  const history = batchRecords(lines);
  const all = history.flatMap(({ hypotheses }) => hypotheses);
  const directions = [...new Set(all.map(({ direction }) => direction))].sort();
  const closed = new Set(lines.filter(({ type }) => type === "CLOSE").map(({ data }) => String(data.direction)));
  return [
    `# Lina campaign ${campaign}`,
    "",
    `Batches: ${history.length}. Registered trials: ${all.length}. Leads: ${all.filter(({ state }) => state === "LEAD").length} (candidates, never evidence). Last stop: ${stoppedBecause}.`,
    "",
    "| Direction | Trials | Leads | Inconclusive | Rejected | Failed | State |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...directions.map((direction) => {
      const mine = all.filter((h) => h.direction === direction);
      const count = (state: HypothesisOutcome) => mine.filter((h) => h.state === state).length;
      return `| ${direction} | ${mine.length} | ${count("LEAD")} | ${count("INCONCLUSIVE")} | ${count("REJECTED")} | ${count("FAILED")} | ${closed.has(direction) ? "CLOSED" : "open"} |`;
    }),
    "",
    "## Leads",
    "",
    ...all.filter(({ state }) => state === "LEAD").map((h) => `- ${h.id} ${h.name} (${h.direction}): mean d ${pct(h.meanExcess)}, p ${h.p.toFixed(4)}`),
    "",
  ].join("\n");
}

/** Commit that added a committed, unchanged file. */
function addedIn(file: string): string {
  const path = relative(REPO_ROOT, file);
  const dirty = execFileSync("git", ["status", "--porcelain", "--", path], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  const added = execFileSync("git", ["log", "--diff-filter=A", "--format=%H", "--", path], { cwd: REPO_ROOT, encoding: "utf8" }).trim().split("\n").filter(Boolean);
  if (dirty || !added.length) throw new Error(`${path} must be committed, unchanged, before the loop runs`);
  return added.at(-1)!;
}

async function main() {
  const campaignId = "c-futures-1";
  const at = process.argv.indexOf("--batches");
  const maxBatches = at > 0 ? Number(process.argv[at + 1]) : Number.POSITIVE_INFINITY;
  const campaignFile = join(CAMPAIGNS_DIR, `${campaignId}.json`);
  const smokeFile = join(CAMPAIGNS_DIR, `${campaignId}-smoke.json`);
  const limitsFile = join(CAMPAIGNS_DIR, `${campaignId}-limits.json`);
  const campaign = JSON.parse(readFileSync(campaignFile, "utf8")) as CampaignFile;
  const smoke = JSON.parse(readFileSync(smokeFile, "utf8")) as { data: { period: { start: string; end: string } }; hypotheses: { spec: BehaviourSpec }[]; limits: { estimateMinutesPerRun: number } };
  const earlier: CampaignAlpha[] = readdirSync(CAMPAIGNS_DIR)
    .filter((name) => /^c-(spot|futures)-\d+\.json$/.test(name) && name !== `${campaignId}.json`)
    .map((name) => JSON.parse(readFileSync(join(CAMPAIGNS_DIR, name), "utf8")) as CampaignAlpha);
  const problems = validateCampaign(campaign, earlier);
  let limits: CampaignLimitsFile | undefined;
  if (existsSync(limitsFile)) {
    addedIn(limitsFile);
    limits = JSON.parse(readFileSync(limitsFile, "utf8")) as CampaignLimitsFile;
    problems.push(...validateLimitsFile(limits, campaign));
  }
  if (problems.length) throw new Error(`the loop may not run: ${problems.join("; ")}`);
  const campaignCommit = addedIn(campaignFile);
  const { spec } = smoke.hypotheses[0];
  const quinnDir = join(REPO_ROOT, "apps/worker/research-quinn");
  const quinnReports = existsSync(quinnDir)
    ? readdirSync(quinnDir).filter((name) => name.endsWith(".json")).map((name) => JSON.parse(readFileSync(join(quinnDir, name), "utf8")) as QuinnReport)
    : [];

  const { loadFuturesBlocks } = await import("./universe.js");
  const { DatabaseLedger } = await import("./lina-ledger-db.js");
  const { prisma } = await import("@trafind/database");
  const { alerter } = await import("../observability/index.js");
  const panels: BlockPanel[] = loadFuturesBlocks(smoke.data.period).map((block, index) => ({
    block: index,
    series: block.map((market) => ({ symbol: market.symbol, candles: market.candles, funding: [...market.fundingRates.entries()].sort(([a], [b]) => a - b) })),
  }));
  if (panels.length !== DISCOVERY_BLOCKS.length) throw new Error("every discovery block must be loaded");

  const ledger = new DatabaseLedger(campaign.id);
  await ledger.open({ trials: campaign.limits.trials, executions: campaign.limits.executions, runtime: campaign.limits.runtimeMinutes });
  const journal = new Journal(new FileJournalStorage(linaJournalPath(campaign.id)));
  try {
    const report = await runLoop(
      campaign,
      {
        panels,
        ledger,
        journal,
        results: new FileResultStore(linaResultsDir(campaign.id)),
        holder: `lina-loop@${hostname()}`,
        now: () => Date.now(),
        today: () => new Date().toISOString().slice(0, 10),
        log: (message) => console.log(message),
        alert: (key, title, severity = "info") => void alerter.send({ key, title, severity }),
      },
      { campaignCommit, base: { market: spec.market, scope: spec.scope, measurement: spec.measurement }, estimateMinutes: smoke.limits.estimateMinutesPerRun, maxBatches, limits, quinnReports },
    );
    const folder = join(RESULTS_ROOT, "lina-c5");
    mkdirSync(folder, { recursive: true });
    for (const batch of report.batches) {
      writeFileSync(join(folder, `${batch.batch}.json`), `${JSON.stringify(batch, null, 1)}\n`);
      writeFileSync(join(folder, `${batch.batch}.md`), batchMarkdown(batch));
    }
    writeFileSync(join(folder, `${campaign.id}.md`), campaignMarkdown(campaign.id, journal.lines(), report.stoppedBecause));
    console.log(`batches ${report.batches.map(({ batch }) => batch).join(", ") || "none"}; stopped: ${report.stoppedBecause}; invariants ${report.invariants.length ? report.invariants.join("; ") : "hold"}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("lina-loop.ts")) await main();
