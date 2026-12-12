/**
 * What: Lina's holdouts: their 6-month slices, the evidence file of recorded exposure and its
 * approval, the registry of units (market, symbol, UTC day), the round timing rules
 * (commit before the slice, the embargo, consumed slices), and which event-days a member may be
 * confirmed on.
 * Why: Revision 5, section 9 (decisions 5, 9 and 11, blocking issue B2). Only stored records make a
 * unit EXPOSED; the user approves the evidence before any unit is ELIGIBLE; a prospective round
 * uses only days from its commit plus the embargo, so nothing seen later can have shaped it. A
 * round may begin inside a slice that has started (the user decided this on 2026-12-12 for B2):
 * its days before commit + embargo are never used. Recorded exposure of those days happens
 * after the commit, so it cannot have shaped the round and does not refuse them (decided
 * 2026-12-12: the office reads the live market every day); it still counts in full for H1. A
 * day the evidence does not cover is UNAUDITED and never used.
 */
import { createHash } from "node:crypto";
import { LINA_RULES, type LinaMarket } from "./lina-rules.js";

export type Holdout = (typeof LINA_RULES.holdouts)[number];
export type HoldoutId = Holdout["id"];

const DAY_MS = 86_400_000;
const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`));
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const addMonths = (day: string, months: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
};
const maxDay = (...days: string[]) => days.reduce((a, b) => (a > b ? a : b));
const minDay = (...days: string[]) => days.reduce((a, b) => (a < b ? a : b));

export function findHoldout(id: string, rules = LINA_RULES): Holdout {
  const holdout = rules.holdouts.find((h) => h.id === id);
  if (!holdout) throw new Error(`no holdout ${id}`);
  return holdout;
}

export interface HoldoutSlice {
  holdout: HoldoutId;
  index: number;
  /** First and last day, inclusive. */
  start: string;
  end: string;
}

/** Slice `index` (from 0): 6-month slices from the holdout's start, cut at its end. */
export function holdoutSlice(holdout: Holdout, index: number, rules = LINA_RULES): HoldoutSlice {
  if (!Number.isInteger(index) || index < 0) throw new Error("a slice index is a whole number from 0");
  const months = rules.confirmation.sliceMonths;
  const start = addMonths(holdout.start, months * index);
  let end = addDays(addMonths(holdout.start, months * (index + 1)), -1);
  if (holdout.end) {
    if (start > holdout.end) throw new Error(`${holdout.id} has no slice ${index}`);
    end = minDay(end, holdout.end);
  }
  return { holdout: holdout.id, index, start, end };
}

export type ExposureSource =
  | "backtest_runs"
  | "paper_trading"
  | "research"
  | "mira_snapshots"
  | "sent_messages"
  | "api_read_log";

export const EXPOSURE_SOURCES: readonly ExposureSource[] = [
  "backtest_runs", "paper_trading", "research", "mira_snapshots", "sent_messages", "api_read_log",
];

/** One stored record that showed or used market data: its days are exposed. */
export interface ExposureRecord {
  source: ExposureSource;
  market: LinaMarket;
  /** "*" when the record covers every symbol of the market. */
  symbol: string;
  /** First and last day, inclusive. */
  start: string;
  end: string;
  reason: string;
  /** The row or file it comes from. */
  ref: string;
}

export interface HoldoutEvidence {
  version: 1;
  holdout: HoldoutId;
  market: LinaMarket;
  /** ISO time the audit ran. */
  generatedAt: string;
  /** The last day audited. */
  through: string;
  sources: { source: ExposureSource; query: string; rows: number }[];
  /** Records that touch the holdout up to `through`, clipped to it. */
  exposures: ExposureRecord[];
  /** Days before this had no logging of office reads, reports and Mira: their units are UNLOGGED. */
  unloggedBefore: string;
  /** What the audit cannot see, in words. */
  limits: string[];
  hash: string;
}

export function evidenceHash(evidence: Omit<HoldoutEvidence, "hash">): string {
  return createHash("sha256").update(JSON.stringify({ ...evidence, hash: undefined })).digest("hex");
}

/** The evidence file for one holdout, from every record found; records off the holdout are dropped. */
export function buildEvidence(input: {
  holdout: Holdout;
  generatedAt: string;
  through: string;
  sources: HoldoutEvidence["sources"];
  records: readonly ExposureRecord[];
  unloggedBefore: string;
  limits: string[];
}): HoldoutEvidence {
  const { holdout, through } = input;
  if (!isDay(through) || !isDay(input.unloggedBefore)) throw new Error("through and unloggedBefore are days");
  const missing = EXPOSURE_SOURCES.filter((source) => !input.sources.some((s) => s.source === source));
  if (missing.length) throw new Error(`the audit must query every source; missing ${missing.join(", ")}`);
  const last = holdout.end ? minDay(holdout.end, through) : through;
  const exposures = input.records
    .filter((record) => record.market === holdout.market && record.start <= last && record.end >= holdout.start)
    .map((record) => ({ ...record, start: maxDay(record.start, holdout.start), end: minDay(record.end, last) }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.symbol.localeCompare(b.symbol) || a.source.localeCompare(b.source) || a.ref.localeCompare(b.ref));
  const draft: Omit<HoldoutEvidence, "hash"> = {
    version: 1,
    holdout: holdout.id,
    market: holdout.market,
    generatedAt: input.generatedAt,
    through,
    sources: [...input.sources].sort((a, b) => a.source.localeCompare(b.source)),
    exposures,
    unloggedBefore: input.unloggedBefore,
    limits: input.limits,
  };
  return { ...draft, hash: evidenceHash(draft) };
}

export interface EvidenceApproval {
  holdout: HoldoutId;
  evidenceHash: string;
  /** Only the user approves evidence (decision 11). */
  by: "USER" | string;
  /**
   * The commit that added the evidence file: what the user read. The worker checks through git
   * that it is that commit and that the approval file itself is committed.
   */
  commit: string;
  approvedOn: string;
}

export function validateApproval(approval: EvidenceApproval | undefined, evidence: HoldoutEvidence): string[] {
  if (!approval) return ["no approval: the user approves the evidence before any unit is ELIGIBLE"];
  const problems: string[] = [];
  const { hash, ...rest } = evidence;
  if (evidenceHash(rest) !== hash) problems.push("the evidence file was changed after it was written");
  if (approval.holdout !== evidence.holdout) problems.push("the approval names another holdout");
  if (approval.evidenceHash !== hash) problems.push("the approval is for other evidence");
  if (approval.by !== "USER") problems.push("only the user approves evidence");
  if (!/^[0-9a-f]{40}$/.test(approval.commit)) problems.push("the approval must name the evidence file's commit (a full git hash)");
  if (!isDay(approval.approvedOn) || approval.approvedOn < evidence.generatedAt.slice(0, 10)) problems.push("the approval is dated before the evidence");
  return problems;
}

/** A slice used by a round: every unit of it for that market, used or not. */
export interface ConsumedSlice {
  roundId: string;
  holdout: HoldoutId;
  index: number;
  market: LinaMarket;
  start: string;
  end: string;
}

/** Units kept for another test, such as forward test 1. */
export interface ReservedPeriod {
  market: LinaMarket;
  /** "*" for every symbol. */
  symbol: string;
  start: string;
  end: string;
  reason: string;
}

export type UnitState = "ELIGIBLE" | "EXPOSED" | "CONSUMED" | "RESERVED" | "UNAUDITED";

export interface UnitStatus {
  state: UnitState;
  reasons: string[];
  /** No logging of office reads, reports or Mira covered this day: ELIGIBLE does not mean unseen. */
  unlogged: boolean;
}

const covers = (period: { symbol: string; start: string; end: string }, symbol: string, day: string) =>
  (period.symbol === "*" || period.symbol === symbol) && period.start <= day && day <= period.end;

export class HoldoutRegistry {
  readonly holdout: Holdout;

  constructor(
    readonly evidence: HoldoutEvidence,
    approval: EvidenceApproval | undefined,
    readonly consumed: readonly ConsumedSlice[] = [],
    readonly reserved: readonly ReservedPeriod[] = [],
    rules = LINA_RULES,
  ) {
    const problems = validateApproval(approval, evidence);
    if (problems.length) throw new Error(`the registry needs approved evidence: ${problems.join("; ")}`);
    this.holdout = findHoldout(evidence.holdout, rules);
  }

  /** A unit's state. States only move away from ELIGIBLE. */
  status(symbol: string, day: string): UnitStatus {
    const { holdout, evidence } = this;
    if (day < holdout.start || (holdout.end && day > holdout.end)) throw new Error(`${day} is outside ${holdout.id}`);
    const unlogged = day < evidence.unloggedBefore;
    const reserved = this.reserved.filter((r) => r.market === holdout.market && covers(r, symbol, day));
    if (reserved.length) return { state: "RESERVED", reasons: reserved.map((r) => r.reason), unlogged };
    const consumed = this.consumed.filter((c) => c.market === holdout.market && c.start <= day && day <= c.end);
    if (consumed.length) return { state: "CONSUMED", reasons: consumed.map((c) => `round ${c.roundId}`), unlogged };
    if (day > evidence.through) return { state: "UNAUDITED", reasons: [`the evidence covers days through ${evidence.through}`], unlogged };
    const exposed = evidence.exposures.filter((e) => covers(e, symbol, day));
    if (exposed.length) return { state: "EXPOSED", reasons: exposed.map((e) => `${e.source}: ${e.reason} (${e.ref})`), unlogged };
    return { state: "ELIGIBLE", reasons: [], unlogged };
  }

  /**
   * Whether the holdout can still confirm anything: invalid when every audited unit of these
   * symbols is EXPOSED. Only a retrospective holdout can be invalid: a prospective round's days
   * all come after its commit.
   */
  validity(symbols: readonly string[]): { valid: boolean; units: number; exposed: number } {
    const last = this.holdout.end ? minDay(this.holdout.end, this.evidence.through) : this.evidence.through;
    let units = 0;
    let exposed = 0;
    for (let day: string = this.holdout.start; day <= last; day = addDays(day, 1)) {
      for (const symbol of symbols) {
        units++;
        if (this.status(symbol, day).state === "EXPOSED") exposed++;
      }
    }
    const valid = this.holdout.kind === "PROSPECTIVE" || (units > 0 && exposed < units);
    return { valid, units, exposed };
  }
}

export interface RoundTiming {
  id: string;
  holdout: HoldoutId;
  slice: number;
  /** The day the round file was committed (UTC). */
  commitDate: string;
}

export interface RoundWindow {
  slice: HoldoutSlice;
  /** First day an event or its outcome may use. */
  firstDay: string;
  lastDay: string;
  label: "PROSPECTIVE" | "RETROSPECTIVE";
}

/**
 * Problems with a round's timing; empty when it may run. A prospective round must leave days in
 * its slice after commit + embargo; a consumed slice is never used again; an invalid holdout
 * confirms nothing.
 */
export function validateRoundTiming(round: RoundTiming, registry?: HoldoutRegistry, symbols: readonly string[] = [], rules = LINA_RULES): string[] {
  const problems: string[] = [];
  const holdout = findHoldout(round.holdout, rules);
  if (!isDay(round.commitDate)) return ["the commit date is not a day"];
  let slice: HoldoutSlice;
  try {
    slice = holdoutSlice(holdout, round.slice, rules);
  } catch (error) {
    return [(error as Error).message];
  }
  const firstDay = roundWindow(round, rules).firstDay;
  if (firstDay > slice.end) {
    problems.push(`round ${round.id} was committed on ${round.commitDate}: commit plus the embargo (${firstDay}) is past its slice's end ${slice.end}`);
  }
  if (registry) {
    if (registry.holdout.id !== holdout.id) problems.push("the registry is for another holdout");
    if (registry.consumed.some((c) => c.holdout === holdout.id && c.index === round.slice)) problems.push(`slice ${round.slice} of ${holdout.id} is consumed`);
    if (symbols.length && !registry.validity(symbols).valid) problems.push(`${holdout.id} is invalid: every audited unit is EXPOSED`);
  }
  return problems;
}

export function roundWindow(round: RoundTiming, rules = LINA_RULES): RoundWindow {
  const holdout = findHoldout(round.holdout, rules);
  const slice = holdoutSlice(holdout, round.slice, rules);
  const embargo = rules.confirmation.embargoDays;
  const prospective = holdout.kind === "PROSPECTIVE";
  const firstDay = prospective ? maxDay(addDays(slice.start, embargo), addDays(round.commitDate, embargo)) : addDays(slice.start, embargo);
  // Every day a prospective round uses comes after its commit plus the embargo.
  return { slice, firstDay, lastDay: slice.end, label: prospective ? "PROSPECTIVE" : "RETROSPECTIVE" };
}

export interface EligibleEvents {
  days: string[];
  refused: { day: string; reason: string }[];
  /** Share of the eligible event-days that are UNLOGGED; every confirmation report shows it. */
  unloggedShare: number;
  /**
   * Share of the eligible event-days of a prospective round with recorded exposure (all after
   * its commit, so allowed); reported, never a refusal.
   */
  exposedAfterCommitShare: number;
  label: RoundWindow["label"];
}

/**
 * The event-days a member may be confirmed on: every day of the event's outcome window (the
 * event day and the `horizonDays` after it) is ELIGIBLE (or, in a prospective round, EXPOSED
 * after its commit), after the member's information date, on or after the round's first day,
 * and inside its slice.
 */
export function eligibleEventDays(input: {
  registry: HoldoutRegistry;
  round: RoundTiming;
  symbol: string;
  informationDate: string;
  eventDays: readonly string[];
  horizonDays: number;
  rules?: typeof LINA_RULES;
}): EligibleEvents {
  const rules = input.rules ?? LINA_RULES;
  const timing = validateRoundTiming(input.round, input.registry, [], rules);
  if (timing.length) throw new Error(`round ${input.round.id} may not run: ${timing.join("; ")}`);
  const window = roundWindow(input.round, rules);
  const days: string[] = [];
  const refused: EligibleEvents["refused"] = [];
  let unlogged = 0;
  let exposedAfterCommit = 0;
  const prospective = window.label === "PROSPECTIVE";
  for (const day of [...new Set(input.eventDays)].sort()) {
    let reason: string | undefined;
    let dayUnlogged = false;
    let dayExposed = false;
    for (let k = 0; k <= input.horizonDays && !reason; k++) {
      const d = addDays(day, k);
      if (d < window.firstDay) reason = d < addDays(window.slice.start, rules.confirmation.embargoDays) ? `${d} is inside the embargo` : `${d} is before the round's commit plus the embargo`;
      else if (d > window.lastDay) reason = `${d} is past the slice`;
      else if (d <= input.informationDate) reason = `${d} is not after the member's information date ${input.informationDate}`;
      else {
        const status = input.registry.status(input.symbol, d);
        if (status.state === "EXPOSED" && prospective) dayExposed = true;
        else if (status.state !== "ELIGIBLE") reason = `${d} is ${status.state}${status.reasons.length ? `: ${status.reasons[0]}` : ""}`;
        dayUnlogged ||= status.unlogged;
      }
    }
    if (reason) refused.push({ day, reason });
    else {
      days.push(day);
      if (dayUnlogged) unlogged++;
      if (dayExposed) exposedAfterCommit++;
    }
  }
  const share = (n: number) => (days.length ? n / days.length : 0);
  return { days, refused, unloggedShare: share(unlogged), exposedAfterCommitShare: share(exposedAfterCommit), label: window.label };
}

/** After a round, its whole slice is CONSUMED for the market, used or not. */
export function consumeSlice(round: RoundTiming, rules = LINA_RULES): ConsumedSlice {
  const holdout = findHoldout(round.holdout, rules);
  const slice = holdoutSlice(holdout, round.slice, rules);
  return { roundId: round.id, holdout: holdout.id, index: slice.index, market: holdout.market, start: slice.start, end: slice.end };
}
