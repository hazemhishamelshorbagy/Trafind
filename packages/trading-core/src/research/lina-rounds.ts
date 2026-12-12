/**
 * What: Lina's confirmation rounds (phase C5b): the round file and its checks, everything the
 * runner refuses for, one member's decision inputs from its slice days, the hand-off of a
 * confirmed behaviour to Quinn, and Quinn's structured failure reports.
 * Why: Revision 5, sections 6.3, 6.4, 9 and 12. A round's members, betting rules and Holm family
 * are fixed by a committed file before its slice; it runs once, after the slice, only with its
 * alpha share and an approved audit. Only a CONFIRMED behaviour is handed off, and Quinn's
 * feedback changes what Lina proposes, never how anything is judged.
 */
import { createHash } from "node:crypto";
import { behaviourSpecId, type BehaviourSpec } from "./behaviour-spec.js";
import { roundShare, type AlphaSpend } from "./alpha-ledger.js";
import { directionOf } from "./lina-directions.js";
import { roundWindow, validateRoundTiming, type HoldoutId, type HoldoutRegistry, type RoundTiming, findHoldout, holdoutSlice } from "./lina-holdouts.js";
import { LINA_RULES, type CampaignFile } from "./lina-rules.js";
import {
  clip,
  clipWidth,
  decideRound,
  leg1,
  leg2,
  seedBettingRule,
  streamCount,
  type BettingRule,
  type MemberDecision,
  type RoundMember,
} from "./lina-statistics.js";
import { findMeasurementBlock } from "./measurement-block.js";

const HOUR_MS = 3_600_000;
export const MAX_ROUND_MEMBERS = 12;

/** What the round file fixes for one member before the slice. */
export interface RoundFileMember {
  id: string;
  name: string;
  spec: BehaviourSpec;
  /** The member's discovery result: its file's SHA-256 and the event-days it holds. */
  discovery: { resultSha256: string; eventDays: number };
  /** Leg 1, fixed from discovery z: clip width k and the seeded betting rule. */
  leg1: { width: number; rule: BettingRule };
}

export interface RoundFile {
  version: 1;
  /** `<campaign>-r<round>`. */
  id: string;
  campaign: string;
  market: "SPOT" | "FUTURES";
  /** 1 to the campaign's rounds; spends α / R whatever happens. */
  round: number;
  holdout: HoldoutId;
  slice: number;
  members: RoundFileMember[];
  approvedBy: "USER";
  approvedOn: string;
}

/** JSON with object keys sorted, so key order never makes two equal values differ. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export const sha256Text = (text: string) => createHash("sha256").update(text).digest("hex");

/** A member's Leg 1 settings, from its discovery z values. */
export function memberLeg1(discoveryZ: readonly number[], rules = LINA_RULES): RoundFileMember["leg1"] {
  const width = clipWidth(discoveryZ, rules.leg1.clipSpreads);
  return { width, rule: seedBettingRule(discoveryZ.map((value) => clip(value, width)), rules.leg1.seedWeight) };
}

/** A registered lead as the journal and result store hold it. */
export interface CampaignLead {
  spec: BehaviourSpec;
  state: string;
  resultSha256: string;
  discoveryZ: number[];
}

/** Every reason the round file is not a valid round of this campaign; empty when it is. */
export function validateRoundFile(file: RoundFile, campaign: CampaignFile, leads: ReadonlyMap<string, CampaignLead>, rules = LINA_RULES): string[] {
  const problems: string[] = [];
  if (file.version !== 1) problems.push("the round file is not version 1");
  if (file.campaign !== campaign.id) problems.push(`the file names campaign ${file.campaign}, not ${campaign.id}`);
  if (file.market !== campaign.market) problems.push("the market is not the campaign's");
  if (!Number.isInteger(file.round) || file.round < 1 || file.round > campaign.rounds) problems.push(`round must be 1 to ${campaign.rounds}`);
  if (file.id !== `${campaign.id}-r${file.round}`) problems.push(`the id must be ${campaign.id}-r${file.round}`);
  try {
    const holdout = findHoldout(file.holdout, rules);
    if (holdout.market !== file.market) problems.push(`${file.holdout} is a ${holdout.market} holdout`);
    holdoutSlice(holdout, file.slice, rules);
  } catch (error) {
    problems.push((error as Error).message);
  }
  if (file.approvedBy !== "USER" || !/^\d{4}-\d{2}-\d{2}$/.test(file.approvedOn ?? "")) problems.push("the user approves every round, with a date");
  if (!file.members.length || file.members.length > MAX_ROUND_MEMBERS) problems.push(`a round holds 1 to ${MAX_ROUND_MEMBERS} members`);
  if (new Set(file.members.map(({ id }) => id)).size !== file.members.length) problems.push("a member appears twice");
  for (const member of file.members) {
    const label = `${member.id} (${member.name})`;
    if (behaviourSpecId(member.spec) !== member.id) problems.push(`${label}: its id is not the id of its spec`);
    const block = findMeasurementBlock(member.spec.measurement.id);
    if (!block || stableJson(block) !== stableJson(member.spec.measurement)) problems.push(`${label}: its measurement is not the frozen block`);
    const lead = leads.get(member.id);
    if (!lead) {
      problems.push(`${label}: not a registered hypothesis of ${campaign.id}`);
      continue;
    }
    if (lead.state !== "LEAD") problems.push(`${label}: is ${lead.state}, not a LEAD`);
    if (lead.resultSha256 !== member.discovery.resultSha256) problems.push(`${label}: its discovery result's hash does not match`);
    if (lead.discoveryZ.length !== member.discovery.eventDays) problems.push(`${label}: its discovery event-days do not match`);
    const expected = memberLeg1(lead.discoveryZ, rules);
    if (stableJson(expected) !== stableJson(member.leg1)) problems.push(`${label}: its Leg 1 settings are not those of its discovery result`);
  }
  return problems;
}

/** The round's timing, as the holdout checks read it. */
export const roundTiming = (file: RoundFile, commitDate: string): RoundTiming => ({ id: file.id, holdout: file.holdout, slice: file.slice, commitDate });

export interface RunnerState {
  file: RoundFile;
  /** The commit that added the file and the day it was made (UTC), if it is committed unchanged. */
  commit?: { hash: string; date: string };
  /** Shares spent by the market's other committed round files (never this file itself). */
  alphaLedger: readonly AlphaSpend[];
  /** The holdout registry, or why none can be built (no evidence or no approval). */
  registry: { registry: HoldoutRegistry } | { problems: string[] };
  /** Problems validateRoundFile found. */
  fileProblems: readonly string[];
  /** Whether the journal already holds this round's result. */
  ran: boolean;
  today: string;
  rules?: typeof LINA_RULES;
}

/** Every reason the runner refuses; empty when the round may run now. */
export function runnerRefusals(state: RunnerState, campaign: CampaignFile): string[] {
  const rules = state.rules ?? LINA_RULES;
  const problems = [...state.fileProblems];
  if (state.ran) problems.push(`round ${state.file.id} has already run: a round runs once`);
  if (!state.commit) {
    problems.push("the round file must be committed, unchanged, before its slice");
    return problems;
  }
  const share = roundShare(
    state.alphaLedger,
    { market: campaign.market, campaignId: campaign.id, round: state.file.round, campaignAlpha: campaign.alpha, rounds: campaign.rounds },
    rules,
  );
  if ("refused" in share) problems.push(...share.refused.map((reason) => `alpha: ${reason}`));
  if ("problems" in state.registry) problems.push(...state.registry.problems.map((reason) => `audit: ${reason}`));
  const timing = roundTiming(state.file, state.commit.date);
  problems.push(...validateRoundTiming(timing, "registry" in state.registry ? state.registry.registry : undefined, [], rules));
  const window = roundWindow(timing, rules);
  if (!(state.today > window.lastDay)) problems.push(`the slice ends on ${window.lastDay}: a round runs once, after its slice`);
  return problems;
}

/** One member's slice measurement, after the eligibility filter. */
export interface MemberSlice {
  id: string;
  /** Eligible event-days in time order. */
  days: { day: string; x: number; z: number; d: number }[];
  refusedDays: number;
  unloggedShare: number;
  exposedAfterCommitShare: number;
}

/** Leg 1 (clipped, with the file's fixed rule), Leg 2 and the mean net return for one member. */
export function memberEvidence(member: RoundFileMember, slice: MemberSlice): RoundMember & { eventDays: number } {
  const streams = streamCount(member.spec.horizon, HOUR_MS);
  const { width, rule } = member.leg1;
  const legOne = slice.days.length
    ? leg1(slice.days.map(({ day, z }) => ({ day, value: clip(z, width) })), rule, width, streams).p
    : 1;
  const test = member.spec.measurement.leg2;
  const d = slice.days.map((day) => day.d);
  return {
    id: member.id,
    leg1: legOne,
    leg2: leg2(d, test.blockDays, test.samples, test.seed),
    meanNet: slice.days.length ? slice.days.reduce((sum, day) => sum + day.x, 0) / slice.days.length : 0,
    eventDays: slice.days.length,
  };
}

/** A member confirmed with fewer eligible event-days than the minimum is not confirmed. */
export function judgeRound(file: RoundFile, slices: readonly MemberSlice[], share: number, rules = LINA_RULES): (MemberDecision & { eventDays: number })[] {
  const evidence = file.members.map((member) => memberEvidence(member, slices.find(({ id }) => id === member.id) ?? { id: member.id, days: [], refusedDays: 0, unloggedShare: 0, exposedAfterCommitShare: 0 }));
  const decisions = decideRound(evidence, share);
  return decisions.map((decision, index) => {
    const { eventDays } = evidence[index];
    if (eventDays >= rules.confirmation.minEventDaysPerSlice) return { ...decision, eventDays };
    return { ...decision, eventDays, confirmed: false, reasons: [...decision.reasons, `${eventDays} eligible event-days, fewer than ${rules.confirmation.minEventDaysPerSlice}`] };
  });
}

/** What goes to Quinn: validity and implementability are separate fields. */
export interface HandOff {
  behaviour: string;
  name: string;
  round: string;
  label: "PROSPECTIVE" | "RETROSPECTIVE";
  validity: "CONFIRMED";
  implementability: "UNTESTED";
  /** A RETROSPECTIVE confirmation needs a later PROSPECTIVE one before any forward test. */
  forwardTestNeeds: string;
  handedOn: string;
}

export function handOffs(file: RoundFile, decisions: readonly MemberDecision[], label: HandOff["label"], handedOn: string): HandOff[] {
  return decisions
    .filter(({ confirmed }) => confirmed)
    .map(({ id }) => ({
      behaviour: id,
      name: file.members.find((member) => member.id === id)!.name,
      round: file.id,
      label,
      validity: "CONFIRMED",
      implementability: "UNTESTED",
      forwardTestNeeds:
        label === "PROSPECTIVE"
          ? "Quinn's strategy test, then the user's approval of its own forward test"
          : "a later PROSPECTIVE confirmation, then Quinn's strategy test and the user's approval",
      handedOn,
    }));
}

export type QuinnReason = "STATISTICAL_FAILURE" | "HIGH_COSTS" | "EXECUTION_DIFFICULTY" | "DATA_QUALITY" | "RISK_MANAGEMENT";

export interface QuinnReport {
  id: string;
  behaviour: string;
  /** The round that confirmed it. */
  round: string;
  reason: QuinnReason;
  notes: string;
  writtenOn: string;
}

const QUINN_REASONS = new Set<QuinnReason>(["STATISTICAL_FAILURE", "HIGH_COSTS", "EXECUTION_DIFFICULTY", "DATA_QUALITY", "RISK_MANAGEMENT"]);

/** Problems with a Quinn report: it concerns a handed-off behaviour and is dated after its slice. */
export function validateQuinnReport(report: QuinnReport, handOff: HandOff | undefined, sliceEnd: string): string[] {
  const problems: string[] = [];
  if (!report.id?.trim()) problems.push("a report has an id");
  if (!QUINN_REASONS.has(report.reason)) problems.push(`reason must be one of ${[...QUINN_REASONS].join(", ")}`);
  if (!handOff || handOff.behaviour !== report.behaviour || handOff.round !== report.round) problems.push("Quinn reports only on a behaviour handed off by that round");
  if (!(report.writtenOn > sliceEnd)) problems.push(`a report is dated after the confirmation slice's end ${sliceEnd}`);
  return problems;
}

/** Quinn's cost and execution reports per direction, which lower its allocation weight. */
export function costFeedback(reports: readonly QuinnReport[], specs: ReadonlyMap<string, BehaviourSpec>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const report of reports) {
    if (report.reason !== "HIGH_COSTS" && report.reason !== "EXECUTION_DIFFICULTY") continue;
    const spec = specs.get(report.behaviour);
    if (!spec) continue;
    const direction = directionOf(spec);
    counts.set(direction, (counts.get(direction) ?? 0) + 1);
  }
  return counts;
}

/** Shares spent: every committed round file of a market, one α / R share each. */
export function alphaLedgerOf(files: readonly RoundFile[], campaigns: ReadonlyMap<string, CampaignFile>): AlphaSpend[] {
  return files.map((file) => {
    const campaign = campaigns.get(file.campaign);
    if (!campaign) throw new Error(`round ${file.id} names an unknown campaign`);
    return { market: campaign.market, campaignId: campaign.id, round: file.round, share: campaign.alpha / campaign.rounds };
  });
}
