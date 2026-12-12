/**
 * What: Lina's research as stored facts, for her room and Rhea's (phase C6): campaigns and their
 * budgets, batches, directions, leads, confirmation rounds and holdout audits, read from the
 * committed campaign, round and evidence files and from Lina's insert-only journal.
 * Why: Revision 5, section 13. The office may only state stored facts; a lead is a candidate,
 * never evidence, and nothing here starts research or decides anything.
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LINA_RULES } from "@trafind/trading-core";

/** The worker's committed folders; the same path from src and from dist. */
const WORKER = fileURLToPath(new URL("../../../worker/", import.meta.url));

export interface ResearchFolders {
  campaigns: string;
  journals: string;
  rounds: string;
  holdouts: string;
}

export const WORKER_FOLDERS: ResearchFolders = {
  campaigns: join(WORKER, "research-campaigns"),
  journals: join(WORKER, "research-journal"),
  rounds: join(WORKER, "research-rounds"),
  holdouts: join(WORKER, "research-results/lina-holdouts"),
};

interface JournalLine {
  key: string;
  type: string;
  data: Record<string, unknown>;
}

interface BatchHypothesis {
  id: string;
  name: string;
  direction: string;
  state: string;
  eventDays: number;
  meanExcess: number;
  p: number;
}

const readJson = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;
const jsonFiles = async (dir: string) => (existsSync(dir) ? (await readdir(dir)).filter((name) => name.endsWith(".json")).sort() : []);

/** "USD_M_FUTURES/1h/indicator+price/universe" as people read it. */
export function directionLabel(direction: string): string {
  const [market, candles, inputs, scope] = direction.split("/");
  return `${market === "SPOT" ? "Spot" : "Futures"}, ${candles}, ${inputs.replaceAll("+", " and ")}, ${scope === "universe" ? "all coins" : "one coin"}`;
}

export async function loadLinaResearch(folders: ResearchFolders = WORKER_FOLDERS, overdrawn: (campaign: string) => Promise<boolean | null> = async () => null) {
  const campaignFiles = (await jsonFiles(folders.campaigns)).filter((name) => /^c-(spot|futures)-\d+\.json$/.test(name));
  const campaigns = await Promise.all(
    campaignFiles.map(async (name) => {
      const campaign = await readJson<{ id: string; market: "SPOT" | "FUTURES"; alpha: number; rounds: number; batches: number; approvedOn: string; limits: { trials: number; executions: number; runtimeMinutes: number } }>(join(folders.campaigns, name));
      const limitsFile = join(folders.campaigns, `${campaign.id}-limits.json`);
      const raises = existsSync(limitsFile) ? (await readJson<{ raises: { trials: number; executions: number; runtimeMinutes: number; approvedOn: string }[] }>(limitsFile)).raises : [];
      const limits = raises.at(-1) ?? campaign.limits;
      const journalFile = join(folders.journals, `lina-${campaign.id}.jsonl`);
      const lines: JournalLine[] = existsSync(journalFile)
        ? (await readFile(journalFile, "utf8")).split("\n").filter(Boolean).map((row) => JSON.parse(row) as JournalLine)
        : [];
      const batches = lines.filter(({ type }) => type === "BATCH").map(({ data }) => data as { batch: string; hypotheses: BatchHypothesis[] });
      const all = batches.flatMap(({ hypotheses }) => hypotheses);
      const closed = new Map(lines.filter(({ type }) => type === "CLOSE").map(({ data }) => [String(data.direction), String(data.closedOn)]));
      const directions = [...new Set(all.map(({ direction }) => direction))].sort().map((direction) => {
        const mine = all.filter((h) => h.direction === direction);
        const count = (state: string) => mine.filter((h) => h.state === state).length;
        return { direction, label: directionLabel(direction), trials: mine.length, leads: count("LEAD"), inconclusive: count("INCONCLUSIVE"), rejected: count("REJECTED"), failed: count("FAILED"), closedOn: closed.get(direction) ?? null };
      });
      const finished = lines.filter(({ type }) => type === "RUN_FINISHED");
      return {
        id: campaign.id,
        market: campaign.market,
        alpha: campaign.alpha,
        rounds: campaign.rounds,
        approvedOn: campaign.approvedOn,
        budget: {
          trials: { used: lines.filter(({ type }) => type === "REG").length, limit: limits.trials },
          executions: { used: lines.filter(({ type }) => type === "RUN_STARTED").length, limit: limits.executions },
          runtimeMinutes: { used: finished.reduce((sum, { data }) => sum + Number(data.minutes ?? 0), 0), limit: limits.runtimeMinutes },
          dataRequests: { used: 0, limit: 0 },
          raises: raises.map(({ approvedOn }) => approvedOn),
          overdrawn: await overdrawn(campaign.id).catch(() => null),
        },
        batches: { used: batches.length, of: campaign.batches, list: batches.map(({ batch, hypotheses }) => ({ batch, trials: hypotheses.length, leads: hypotheses.filter(({ state }) => state === "LEAD").length })) },
        directions,
        leads: all
          .filter(({ state }) => state === "LEAD")
          .map(({ id, name, direction, eventDays, meanExcess, p }) => ({ id, name, direction: directionLabel(direction), eventDays, meanExcess, p }))
          .sort((a, b) => b.meanExcess - a.meanExcess),
        roundsRun: lines.filter(({ type }) => type === "ROUND").map(({ data }) => data),
      };
    }),
  );

  const rounds = await Promise.all(
    (await jsonFiles(folders.rounds)).map(async (name) => {
      const file = await readJson<{ id: string; campaign: string; round: number; holdout: string; slice: number; approvedOn: string; members: { id: string; name: string }[] }>(join(folders.rounds, name));
      const campaign = campaigns.find(({ id }) => id === file.campaign);
      const ran = campaign?.roundsRun.find((result) => result.round === file.id) as { label: string; decisions: { id: string; confirmed: boolean }[] } | undefined;
      const holdout = LINA_RULES.holdouts.find(({ id }) => id === file.holdout);
      return {
        id: file.id,
        campaign: file.campaign,
        round: file.round,
        holdout: file.holdout,
        slice: file.slice,
        share: campaign ? campaign.alpha / campaign.rounds : null,
        label: holdout?.kind === "PROSPECTIVE" ? "PROSPECTIVE" : "RETROSPECTIVE",
        approvedOn: file.approvedOn,
        members: file.members.map(({ id, name }) => ({ id, name, confirmed: ran ? ran.decisions.some((d) => d.id === id && d.confirmed) : null })),
        state: ran ? "RAN" : "WAITING_FOR_SLICE",
      };
    }),
  );

  const holdouts = await Promise.all(
    LINA_RULES.holdouts.map(async ({ id }) => {
      const evidence = (await jsonFiles(folders.holdouts)).filter((name) => name.startsWith(`${id}-evidence-`)).at(-1);
      const approvalFile = join(folders.holdouts, `${id}-approval.json`);
      const audit = evidence ? await readJson<{ through: string; exposures: unknown[]; hash: string }>(join(folders.holdouts, evidence)) : null;
      const approval = existsSync(approvalFile) ? await readJson<{ evidenceHash: string; approvedOn: string }>(approvalFile) : null;
      return {
        holdout: id,
        auditedThrough: audit?.through ?? null,
        exposures: audit?.exposures.length ?? null,
        approvedOn: approval && audit && approval.evidenceHash === audit.hash ? approval.approvedOn : null,
      };
    }),
  );

  const spent = (market: string) => ({
    campaigns: campaigns.filter((c) => c.market === market).reduce((sum, c) => sum + c.alpha, 0),
    rounds: rounds.filter((r) => campaigns.find((c) => c.id === r.campaign)?.market === market).reduce((sum, r) => sum + (r.share ?? 0), 0),
  });
  return {
    campaigns: campaigns.map(({ roundsRun: _roundsRun, ...rest }) => rest),
    rounds,
    holdoutAudits: holdouts,
    alpha: { SPOT: spent("SPOT"), FUTURES: spent("FUTURES"), lifetimePerMarket: LINA_RULES.alpha.lifetimePerMarket },
  };
}

export type LinaResearch = Awaited<ReturnType<typeof loadLinaResearch>>;
