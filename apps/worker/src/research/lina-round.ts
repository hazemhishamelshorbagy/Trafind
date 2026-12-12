/**
 * What: Lina's confirmation rounds (phase C5b), from the command line:
 *   pnpm research:lina-round draft <round> <holdout> <slice> <hypothesis ids...>   writes a round file for review
 *   pnpm research:lina-round check <round id>                                     lists what blocks the run
 *   pnpm research:lina-round run <round id>                                       runs it once, after its slice
 * Why: Revision 5, sections 6.3, 6.4 and 9. The file fixes members, betting rules and the Holm
 * family before the slice; the runner refuses without a clean commit, the alpha share, an
 * approved audit or matching hashes, and a round never runs twice (its ROUND journal line).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, relative } from "node:path";
import {
  alphaLedgerOf,
  consumeSlice,
  eligibleEventDays,
  handOffs,
  Journal,
  judgeRound,
  LINA_RULES,
  LinaRecorder,
  measureBehaviourSpec,
  memberLeg1,
  roundShare,
  roundTiming,
  roundWindow,
  runnerRefusals,
  sha256Text,
  validateRoundFile,
  type BehaviourSpec,
  type CampaignFile,
  type CampaignLead,
  type ConsumedSlice,
  type HoldoutRegistry,
  type JournalLine,
  type LedgerStore,
  type MemberSlice,
  type ResultStore,
  type RoundFile,
  type SpecSeries,
} from "@trafind/trading-core";
import { FileJournalStorage, FileResultStore, linaJournalPath, linaResultsDir } from "./lina-journal-file.js";
import { CAMPAIGNS_DIR, type MeasuredContent } from "./lina-smoke.js";
import { REPO_ROOT, RESULTS_ROOT } from "./paths.js";

export const ROUNDS_DIR = join(REPO_ROOT, "apps/worker/research-rounds");
const DAY_MS = 86_400_000;

/** Every registered hypothesis's last state and its discovery result, from the journal. */
export function campaignLeads(lines: readonly JournalLine[], results: ResultStore): Map<string, CampaignLead> {
  const states = new Map<string, string>();
  for (const line of lines.filter(({ type }) => type === "BATCH")) {
    for (const h of (line.data.hypotheses as { id: string; state: string }[]) ?? []) states.set(h.id, h.state);
  }
  const leads = new Map<string, CampaignLead>();
  for (const reg of lines.filter(({ type }) => type === "REG")) {
    const id = reg.key.slice(4);
    const fin = lines.filter(({ key }) => key.startsWith(`fin:${id}:`)).at(-1);
    if (!fin) continue;
    const content = results.read(id, Number(fin.key.split(":")[2]));
    if (!content) continue;
    const measured = JSON.parse(content) as MeasuredContent;
    leads.set(id, {
      spec: reg.data.spec as BehaviourSpec,
      state: states.get(id) ?? "UNSCREENED",
      resultSha256: sha256Text(content),
      discoveryZ: measured.days.map(({ z }) => z),
    });
  }
  return leads;
}

/** A round file for review: members, their discovery hashes and their fixed Leg 1 settings. */
export function draftRound(input: {
  campaign: CampaignFile;
  round: number;
  holdout: RoundFile["holdout"];
  slice: number;
  members: { id: string; name: string }[];
  leads: ReadonlyMap<string, CampaignLead>;
  approvedOn: string;
}): RoundFile {
  return {
    version: 1,
    id: `${input.campaign.id}-r${input.round}`,
    campaign: input.campaign.id,
    market: input.campaign.market,
    round: input.round,
    holdout: input.holdout,
    slice: input.slice,
    members: input.members.map(({ id, name }) => {
      const lead = input.leads.get(id);
      if (!lead) throw new Error(`${id} is not a measured hypothesis of ${input.campaign.id}`);
      return { id, name, spec: lead.spec, discovery: { resultSha256: lead.resultSha256, eventDays: lead.discoveryZ.length }, leg1: memberLeg1(lead.discoveryZ) };
    }),
    approvedBy: "USER",
    approvedOn: input.approvedOn,
  };
}

/**
 * One member's slice: measured on the slice's own point-in-time universe, then only the
 * event-days whose whole outcome window is eligible for every coin with an event that day.
 */
export function memberSlice(input: {
  file: RoundFile;
  member: RoundFile["members"][number];
  series: readonly SpecSeries[];
  registry: HoldoutRegistry;
  commitDate: string;
  informationDate: string;
}): MemberSlice {
  const timing = roundTiming(input.file, input.commitDate);
  const window = roundWindow(timing);
  const period = { start: window.firstDay, end: new Date(Date.parse(`${window.lastDay}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10) };
  const measured = measureBehaviourSpec(input.member.spec, input.series, { period });
  // From the signal's day to its exit: entry is the next candle, so a late signal ends a day later.
  const horizonDays = Math.ceil((input.member.spec.horizon * 3_600_000) / DAY_MS) + 1;
  const symbolsByDay = new Map<string, Set<string>>();
  for (const event of measured.events) {
    const day = new Date(event.signalTime).toISOString().slice(0, 10);
    symbolsByDay.set(day, (symbolsByDay.get(day) ?? new Set()).add(event.symbol));
  }
  const refused = new Set<string>();
  let unlogged = 0;
  let exposed = 0;
  const bySymbol = new Map<string, string[]>();
  for (const [day, symbols] of symbolsByDay) for (const symbol of symbols) bySymbol.set(symbol, [...(bySymbol.get(symbol) ?? []), day]);
  for (const [symbol, days] of bySymbol) {
    const eligible = eligibleEventDays({ registry: input.registry, round: timing, symbol, informationDate: input.informationDate, eventDays: days, horizonDays });
    for (const { day } of eligible.refused) refused.add(day);
    unlogged = Math.max(unlogged, eligible.unloggedShare);
    exposed = Math.max(exposed, eligible.exposedAfterCommitShare);
  }
  const days = measured.days.filter(({ day }) => !refused.has(day)).map(({ day, x, z, d }) => ({ day, x, z, d }));
  return { id: input.member.id, days, refusedDays: measured.days.length - days.length, unloggedShare: unlogged, exposedAfterCommitShare: exposed };
}

export interface RoundResult {
  round: string;
  label: "PROSPECTIVE" | "RETROSPECTIVE";
  share: number;
  window: { firstDay: string; lastDay: string };
  decisions: ReturnType<typeof judgeRound>;
  slices: Omit<MemberSlice, "days">[];
  handOffs: ReturnType<typeof handOffs>;
  consumed: ConsumedSlice;
}

export interface RoundDeps {
  campaign: CampaignFile;
  file: RoundFile;
  commit?: { hash: string; date: string };
  /** Every committed round file of every campaign, for the alpha ledger. */
  committedRounds: readonly RoundFile[];
  campaigns: ReadonlyMap<string, CampaignFile>;
  registry: { registry: HoldoutRegistry } | { problems: string[] };
  journal: Journal;
  ledger: LedgerStore;
  results: ResultStore;
  holder: string;
  now: () => number;
  today: string;
  /** The slice's point-in-time universe with warm-up candles before the window. */
  loadSlice: (window: { firstDay: string; lastDay: string }) => SpecSeries[];
}

/** Runs a round once, or returns why it may not. */
export async function runRound(deps: RoundDeps, rules = LINA_RULES): Promise<{ refused: string[] } | { result: RoundResult }> {
  const lines = deps.journal.lines();
  const leads = campaignLeads(lines, deps.results);
  const refused = runnerRefusals(
    {
      file: deps.file,
      commit: deps.commit,
      alphaLedger: alphaLedgerOf(deps.committedRounds.filter((other) => other.id !== deps.file.id), deps.campaigns),
      registry: deps.registry,
      fileProblems: validateRoundFile(deps.file, deps.campaign, leads, rules),
      ran: lines.some(({ key }) => key === `round:${deps.file.id}`),
      today: deps.today,
      rules,
    },
    deps.campaign,
  );
  if (refused.length) return { refused };
  const recorder = new LinaRecorder({ journal: deps.journal, ledger: deps.ledger, results: deps.results }, deps.holder);
  await recorder.start(deps.now());
  const registry = (deps.registry as { registry: HoldoutRegistry }).registry;
  const timing = roundTiming(deps.file, deps.commit!.date);
  const window = roundWindow(timing, rules);
  const series = deps.loadSlice(window);
  const share = deps.campaign.alpha / deps.campaign.rounds;
  const slices = deps.file.members.map((member) => {
    const reg = lines.find(({ key }) => key === `reg:${member.id}`)!;
    return memberSlice({ file: deps.file, member, series, registry, commitDate: deps.commit!.date, informationDate: String(reg.data.informationDate) });
  });
  const decisions = judgeRound(deps.file, slices, share, rules);
  const result: RoundResult = {
    round: deps.file.id,
    label: window.label,
    share,
    window: { firstDay: window.firstDay, lastDay: window.lastDay },
    decisions,
    slices: slices.map(({ days: _days, ...rest }) => rest),
    handOffs: handOffs(deps.file, decisions, window.label, deps.today),
    consumed: consumeSlice(timing, rules),
  };
  await recorder.note(`round:${deps.file.id}`, "ROUND", { ...result, fileSha256: sha256Text(JSON.stringify(deps.file)), commit: deps.commit!.hash } as unknown as Record<string, unknown>);
  return { result };
}

export function roundMarkdown(result: RoundResult): string {
  return [
    `# Lina round ${result.round} (${result.label})`,
    "",
    `Window ${result.window.firstDay} to ${result.window.lastDay}; alpha share ${result.share}; Holm across ${result.decisions.length} members.`,
    "CONFIRMED means both legs passed at the round's Holm level: a valid behaviour, not a profitable strategy. Implementability is Quinn's test.",
    "",
    "| Member | p (max of legs) | Event-days | Confirmed | Reasons |",
    "| --- | --- | --- | --- | --- |",
    ...result.decisions.map((d) => `| ${d.id} | ${d.p.toFixed(4)} | ${d.eventDays} | ${d.confirmed ? "CONFIRMED" : "no"} | ${d.reasons.join("; ")} |`),
    "",
    `Slice ${result.consumed.holdout}/${result.consumed.index} (${result.consumed.start} to ${result.consumed.end}) is now CONSUMED.`,
    "",
  ].join("\n");
}

const git = (args: string[]) => execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();

/** The commit that added a file and its UTC day, if the file is committed unchanged. */
export function committedFile(file: string): { hash: string; date: string } | undefined {
  const path = relative(REPO_ROOT, file);
  if (git(["status", "--porcelain", "--", path])) return undefined;
  const added = git(["log", "--diff-filter=A", "--format=%H %cI", "--", path]).split("\n").filter(Boolean).at(-1);
  if (!added) return undefined;
  const [hash, date] = added.split(" ");
  return { hash, date: new Date(date).toISOString().slice(0, 10) };
}

const readJson = <T>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const campaign = readJson<CampaignFile>(join(CAMPAIGNS_DIR, "c-futures-1.json"));
  const journal = new Journal(new FileJournalStorage(linaJournalPath(campaign.id)));
  const results = new FileResultStore(linaResultsDir(campaign.id));
  const leads = campaignLeads(journal.lines(), results);
  mkdirSync(ROUNDS_DIR, { recursive: true });
  const roundFiles = () => readdirSync(ROUNDS_DIR).filter((name) => name.endsWith(".json")).map((name) => join(ROUNDS_DIR, name));

  if (command === "draft") {
    const [round, holdout, slice, ...ids] = args;
    const names = new Map(journal.lines().filter(({ type }) => type === "REG").map(({ key, data }) => [key.slice(4), String(data.name)]));
    const file = draftRound({
      campaign,
      round: Number(round),
      holdout: holdout as RoundFile["holdout"],
      slice: Number(slice),
      members: ids.map((id) => ({ id, name: names.get(id) ?? id })),
      leads,
      approvedOn: new Date().toISOString().slice(0, 10),
    });
    const problems = validateRoundFile(file, campaign, leads);
    if (problems.length) throw new Error(`the draft is not a valid round: ${problems.join("; ")}`);
    const path = join(ROUNDS_DIR, `${file.id}.json`);
    if (existsSync(path)) throw new Error(`${relative(REPO_ROOT, path)} exists: a round file is never edited`);
    writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`);
    console.log(`wrote ${relative(REPO_ROOT, path)}: commit it with the user's approval before ${file.holdout} slice ${file.slice} begins`);
    return;
  }

  const id = args[0];
  const path = join(ROUNDS_DIR, `${id}.json`);
  if (!existsSync(path)) throw new Error(`no round file ${relative(REPO_ROOT, path)}`);
  const file = readJson<RoundFile>(path);
  const committed = roundFiles().filter((other) => committedFile(other)).map((other) => readJson<RoundFile>(other));
  const { loadHoldoutRegistry } = await import("./lina-holdout-registry.js");
  const consumed = journal.lines().filter(({ type }) => type === "ROUND").map(({ data }) => data.consumed as ConsumedSlice);
  const registry = loadHoldoutRegistry(file.holdout, consumed);
  const commit = committedFile(path);
  const share = roundShare(alphaLedgerOf(committed.filter((other) => other.id !== file.id), new Map([[campaign.id, campaign]])), {
    market: campaign.market, campaignId: campaign.id, round: file.round, campaignAlpha: campaign.alpha, rounds: campaign.rounds,
  });

  if (command === "check") {
    const problems = runnerRefusals(
      {
        file,
        commit,
        alphaLedger: alphaLedgerOf(committed.filter((other) => other.id !== file.id), new Map([[campaign.id, campaign]])),
        registry,
        fileProblems: validateRoundFile(file, campaign, leads),
        ran: journal.lines().some(({ key }) => key === `round:${file.id}`),
        today: new Date().toISOString().slice(0, 10),
      },
      campaign,
    );
    if (commit) {
      const window = roundWindow(roundTiming(file, commit.date));
      console.log(`${file.id}: ${window.label}, window ${window.firstDay} to ${window.lastDay}, share ${"share" in share ? share.share : "refused"}`);
    }
    console.log(problems.length ? `may not run yet:\n- ${problems.join("\n- ")}` : "may run");
    return;
  }

  if (command === "run") {
    const { DatabaseLedger } = await import("./lina-ledger-db.js");
    const { prisma } = await import("@trafind/database");
    try {
      const outcome = await runRound({
        campaign,
        file,
        commit,
        committedRounds: committed,
        campaigns: new Map([[campaign.id, campaign]]),
        registry,
        journal,
        ledger: new DatabaseLedger(campaign.id),
        results,
        holder: `lina-round@${hostname()}`,
        now: () => Date.now(),
        today: new Date().toISOString().slice(0, 10),
        loadSlice: () => {
          throw new Error("no loader for confirmation-slice data yet: build it (approved Binance archives, point-in-time universe) when the slice has ended");
        },
      });
      if ("refused" in outcome) {
        console.log(`refused:\n- ${outcome.refused.join("\n- ")}`);
        process.exitCode = 1;
        return;
      }
      const folder = join(RESULTS_ROOT, "lina-rounds");
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, `${file.id}.json`), `${JSON.stringify(outcome.result, null, 1)}\n`);
      writeFileSync(join(folder, `${file.id}.md`), roundMarkdown(outcome.result));
      console.log(`${file.id}: ${outcome.result.decisions.filter(({ confirmed }) => confirmed).length} confirmed`);
    } finally {
      await prisma.$disconnect();
    }
    return;
  }
  throw new Error("usage: lina-round draft <round> <holdout> <slice> <ids...> | check <round id> | run <round id>");
}

if (process.argv[1]?.endsWith("lina-round.ts")) await main();
