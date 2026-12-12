/**
 * What: Lina's hypothesis lifecycle and lineage: the states and their transitions, the campaign
 * seed, the data units of the discovery history, the A/B split of every root, the inheritance
 * table that says which units a hypothesis may be measured on, and its information date.
 * Why: Revision 5, sections 7 and 8, phase C2 (decision 6, B9). The split depends only on the
 * campaign seed, fixed by the campaign's commit before any proposal, and on the root id, the
 * hash of the spec; so a portion cannot be chosen after seeing results, and a lineage never
 * measures the same unit twice.
 */
import { createHash, createHmac } from "node:crypto";

/** The eight discovery blocks (study 8's BLOCK_STARTS), each up to the next start; the last ends 2026-12-10. */
export const DISCOVERY_BLOCKS: readonly { start: string; end: string }[] = Object.freeze(
  ["2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01", "2024-12-10", "2025-06-10", "2025-12-10", "2026-06-10"].map(
    (start, index, starts) => Object.freeze({ start, end: starts[index + 1] ?? "2026-12-10" }),
  ),
);

export type HypothesisState =
  | "PROPOSED"
  | "REFUSED"
  | "DUPLICATE"
  | "NEAR_DUPLICATE"
  | "DIRECTION_CLOSED"
  | "DEFERRED_SAMPLE"
  | "READY"
  | "REGISTERED"
  | "RUNNING"
  | "LEAD"
  | "REJECTED"
  | "INCONCLUSIVE"
  | "ABANDONED"
  | "FAILED_BUDGET"
  | "FAILED_ERROR"
  | "FROZEN"
  | "CONFIRMING"
  | "CONFIRMED"
  | "NOT_CONFIRMED"
  | "HANDED_OFF";

/** Section 8's transitions. A state missing here is final. */
const NEXT: Readonly<Partial<Record<HypothesisState, readonly HypothesisState[]>>> = Object.freeze({
  PROPOSED: ["READY", "REFUSED", "DUPLICATE", "NEAR_DUPLICATE", "DEFERRED_SAMPLE", "DIRECTION_CLOSED"],
  DEFERRED_SAMPLE: ["PROPOSED"],
  READY: ["REGISTERED"],
  REGISTERED: ["RUNNING", "ABANDONED", "FAILED_BUDGET"],
  RUNNING: ["LEAD", "REJECTED", "INCONCLUSIVE", "FAILED_ERROR", "FAILED_BUDGET"],
  LEAD: ["FROZEN"],
  FROZEN: ["CONFIRMING"],
  CONFIRMING: ["CONFIRMED", "NOT_CONFIRMED", "INCONCLUSIVE"],
  CONFIRMED: ["HANDED_OFF"],
});

/** States that count as a trial: from the registration line on. */
export const TRIAL_STATES: ReadonlySet<HypothesisState> = new Set([
  "REGISTERED", "RUNNING", "LEAD", "REJECTED", "INCONCLUSIVE", "ABANDONED", "FAILED_BUDGET",
  "FAILED_ERROR", "FROZEN", "CONFIRMING", "CONFIRMED", "NOT_CONFIRMED", "HANDED_OFF",
]);

export function canTransition(from: HypothesisState, to: HypothesisState): boolean {
  return NEXT[from]?.includes(to) ?? false;
}

export function assertTransition(from: HypothesisState, to: HypothesisState): void {
  if (!canTransition(from, to)) throw new Error(`A hypothesis cannot go from ${from} to ${to}`);
}

/** seed = SHA-256(campaign id ‖ commit hash of the campaign file), hex. */
export function campaignSeed(campaignId: string, campaignCommit: string): string {
  if (!/^[0-9a-f]{40}$/.test(campaignCommit)) throw new Error("The campaign commit must be a full 40-hex git hash");
  return createHash("sha256").update(`${campaignId}\u0000${campaignCommit}`).digest("hex");
}

/** A unit is "<block>/<symbol>" for a market-wide hypothesis, "<block>/<YYYY-MM>" for one asset. */
export type DataUnit = string;

export const unitKey = (block: number, unit: string): DataUnit => `${block}/${unit}`;
export const unitBlock = (unit: DataUnit): number => Number(unit.slice(0, unit.indexOf("/")));

/** The calendar months of one asset inside a block: its single-asset units. */
export function assetMonthUnits(block: number): DataUnit[] {
  const { start, end } = DISCOVERY_BLOCKS[block];
  const months: DataUnit[] = [];
  const cursor = new Date(`${start.slice(0, 7)}-01T00:00:00Z`);
  while (cursor.toISOString().slice(0, 10) < end) {
    months.push(unitKey(block, cursor.toISOString().slice(0, 7)));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

export interface RootSplit {
  seed: string;
  rootId: string;
  market: string;
  /** Portion A: the root's own discovery run. */
  a: DataUnit[];
  /** Portion B: kept for the lineage's one material retry. */
  b: DataUnit[];
  /** SHA-256 of the seed, root, market and both lists, for the lineage record. */
  hash: string;
}

/**
 * Stratified by block: in each block the units are ordered by HMAC-SHA256(seed, root id ‖ market
 * ‖ block ‖ unit); the first half, rounded up, is A and the rest B.
 */
export function splitRoot(seed: string, rootId: string, market: string, unitsByBlock: Readonly<Record<number, readonly string[]>>): RootSplit {
  const a: DataUnit[] = [];
  const b: DataUnit[] = [];
  for (const block of Object.keys(unitsByBlock).map(Number).sort((x, y) => x - y)) {
    const units = [...new Set(unitsByBlock[block])];
    const ordered = units
      .map((unit) => ({ unit, rank: createHmac("sha256", seed).update(`${rootId}\u0000${market}\u0000${block}\u0000${unit}`).digest("hex") }))
      .sort((x, y) => (x.rank < y.rank ? -1 : x.rank > y.rank ? 1 : 0));
    const half = Math.ceil(ordered.length / 2);
    ordered.forEach(({ unit }, index) => (index < half ? a : b).push(unitKey(block, unit)));
  }
  a.sort();
  b.sort();
  const hash = createHash("sha256").update(JSON.stringify({ seed, rootId, market, a, b })).digest("hex");
  return { seed, rootId, market, a, b, hash };
}

/** Recomputes a stored split and says whether it matches: anyone with the commit can check it. */
export function verifySplit(split: RootSplit, unitsByBlock: Readonly<Record<number, readonly string[]>>): boolean {
  const again = splitRoot(split.seed, split.rootId, split.market, unitsByBlock);
  return again.hash === split.hash && JSON.stringify(again.a) === JSON.stringify(split.a) && JSON.stringify(again.b) === JSON.stringify(split.b);
}

/** What a lineage knows about one root. */
export interface RootRecord {
  split: RootSplit;
  /** Whether the root itself has been measured (on A). */
  measured: boolean;
  /** The hypothesis that used the root's one retry, if any. */
  retryUsedBy?: string;
}

export type LineageKind =
  /** No measured ancestor: its own A. Includes a hypothesis inspired only by a Mira snapshot. */
  | "root"
  /** A retry, mutation, or Quinn- or Mira-derived child of one measured lineage. */
  | "descendant"
  /** Two roots joined by AND. */
  | "combination";

export type Allowed =
  | { units: DataUnit[]; usesRetryOf: string[] }
  | { deferred: string };

/**
 * Section 7's inheritance table. `measuredByLineage` holds every unit any member of these
 * lineages has measured; they are never measured again by them (D2).
 */
export function allowedUnits(
  kind: LineageKind,
  roots: readonly RootRecord[],
  measuredByLineage: ReadonlySet<DataUnit>,
): Allowed {
  const fresh = (units: readonly DataUnit[]) => units.filter((unit) => !measuredByLineage.has(unit));
  if (kind === "root") {
    if (roots.length !== 1) throw new Error("A root has exactly its own split");
    return { units: fresh(roots[0].split.a), usesRetryOf: [] };
  }
  if (kind === "descendant") {
    if (roots.length !== 1) throw new Error("A descendant belongs to one root's lineage");
    const [root] = roots;
    if (!root.measured) return { deferred: "its root has not been measured: propose it as a root instead" };
    if (root.retryUsedBy) return { deferred: `the root's retry was used by ${root.retryUsedBy}: no discovery data is left` };
    return { units: fresh(root.split.b), usesRetryOf: [root.split.rootId] };
  }
  if (roots.length !== 2 || roots[0].split.rootId === roots[1].split.rootId) throw new Error("A combination joins two different roots");
  const used = roots.find(({ retryUsedBy }) => retryUsedBy);
  if (used) return { deferred: `root ${used.split.rootId}'s retry was used by ${used.retryUsedBy}` };
  const second = new Set(roots[1].split.b);
  return { units: fresh(roots[0].split.b.filter((unit) => second.has(unit))), usesRetryOf: roots.map(({ split }) => split.rootId) };
}

export interface LineageRecord {
  /** The hypothesis id. */
  id: string;
  kind: LineageKind;
  parents: string[];
  /** Root ids of its lineage: one, or two for a combination. */
  roots: string[];
  /** Snapshot ids, Quinn report ids, proposer and model versions. */
  sources: { kind: "MIRA_SNAPSHOT" | "QUINN_REPORT" | "STUDY" | "PROPOSER"; id: string; date: string }[];
  /** For a descendant or combination: what changed, as the proposer states it. */
  change?: string;
  /** The split of a root, stored with it. */
  split?: RootSplit;
  direction: string;
  /** Latest of its sources', its parents', and the last day any ancestor measured. */
  informationDate: string;
}

/** The latest date among sources, parents' information dates and the ancestors' measured days. */
export function informationDate(sources: readonly { date: string }[], parentDates: readonly string[], lastMeasuredDays: readonly string[]): string {
  const dates = [...sources.map(({ date }) => date), ...parentDates, ...lastMeasuredDays];
  for (const date of dates) if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Not a date: ${date}`);
  return dates.reduce((latest, date) => (date > latest ? date : latest), "0000-00-00");
}
