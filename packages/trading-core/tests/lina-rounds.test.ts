/**
 * What: Tests Lina's confirmation rounds: the round file's checks, every refusal of the runner
 * (no commit, no share, no approved audit, mismatched hashes, a slice not ended, a round run
 * before), the decision on planted and null slices, the hand-off and Quinn's reports.
 * Why: Phase C5b's pass rules: the runner refuses without commit, share, audit approval or
 * matching hashes; a round never runs twice.
 */
import { describe, expect, test } from "vitest";
import {
  behaviourSpecId,
  buildEvidence,
  costFeedback,
  directionOf,
  EXPOSURE_SOURCES,
  findHoldout,
  findMeasurementBlock,
  handOffs,
  HoldoutRegistry,
  judgeRound,
  memberLeg1,
  runnerRefusals,
  validateQuinnReport,
  validateRoundFile,
  type BehaviourSpec,
  type CampaignFile,
  type CampaignLead,
  type MemberSlice,
  type RoundFile,
} from "../src/index.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const campaign: CampaignFile = {
  id: "c-futures-1", market: "FUTURES", rulesVersion: "lina-rules-v3", alpha: 0.05, rounds: 4, screenLevel: 0.2, batchLevel: 0.0125, batches: 8, maxBatchSize: 12,
  limits: { trials: 96, executions: 96, runtimeMinutes: 480, dataRequests: 0 }, approvedOn: "2026-12-13",
} as CampaignFile;

const spec = (n: number): BehaviourSpec => ({
  version: 1, market: "USD_M_FUTURES", candles: "1h", scope: { universe: "study-8-top-20" }, side: "long", horizon: 6,
  factors: [[{ when: { cmp: "<", left: { in: "return", n }, right: { const: -0.03 } } }]], measurement: findMeasurementBlock("m-futures-net-v2")!,
});

let state = 99;
const random = () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const discoveryZ = Array.from({ length: 300 }, () => 0.004 + (random() - 0.5) * 0.04);
const leads = new Map<string, CampaignLead>([
  [behaviourSpecId(spec(5)), { spec: spec(5), state: "LEAD", resultSha256: "a".repeat(64), discoveryZ }],
  [behaviourSpecId(spec(10)), { spec: spec(10), state: "LEAD", resultSha256: "b".repeat(64), discoveryZ }],
  [behaviourSpecId(spec(20)), { spec: spec(20), state: "REJECTED", resultSha256: "c".repeat(64), discoveryZ }],
]);
const member = (n: number) => {
  const id = behaviourSpecId(spec(n));
  const lead = leads.get(id)!;
  return { id, name: `drop ${n}`, spec: spec(n), discovery: { resultSha256: lead.resultSha256, eventDays: lead.discoveryZ.length }, leg1: memberLeg1(lead.discoveryZ) };
};
const file: RoundFile = { version: 1, id: "c-futures-1-r1", campaign: "c-futures-1", market: "FUTURES", round: 1, holdout: "H3", slice: 0, members: [member(5), member(10)], approvedBy: "USER", approvedOn: "2026-12-13" };

function registry(): HoldoutRegistry {
  const evidence = buildEvidence({
    holdout: findHoldout("H3"), generatedAt: "2027-12-20T00:00:00.000Z", through: "2027-12-19",
    sources: EXPOSURE_SOURCES.map((source) => ({ source, query: source, rows: 0 })), records: [], unloggedBefore: "2026-12-13", limits: ["test"],
  });
  return new HoldoutRegistry(evidence, { holdout: "H3", evidenceHash: evidence.hash, by: "USER", commit: COMMIT, approvedOn: "2027-12-20" }, [], []);
}

const ready = { file, commit: { hash: COMMIT, date: "2026-12-13" }, alphaLedger: [], registry: { registry: registry() }, fileProblems: [], ran: false, today: "2027-12-20" };

describe("round file", () => {
  test("a round of leads with their own settings is valid", () => {
    expect(validateRoundFile(file, campaign, leads)).toEqual([]);
  });

  test("refuses a changed spec, other Leg 1 settings, a non-lead, a wrong hash, the wrong market", () => {
    const changed = structuredClone(file);
    changed.members[0].spec.horizon = 12;
    expect(validateRoundFile(changed, campaign, leads).join()).toContain("not the id of its spec");
    const loose = structuredClone(file);
    loose.members[0].leg1.width *= 2;
    expect(validateRoundFile(loose, campaign, leads).join()).toContain("Leg 1 settings");
    expect(validateRoundFile({ ...file, members: [...file.members, member(20)] }, campaign, leads).join()).toContain("not a LEAD");
    const hash = structuredClone(file);
    hash.members[1].discovery.resultSha256 = "d".repeat(64);
    expect(validateRoundFile(hash, campaign, leads).join()).toContain("hash does not match");
    expect(validateRoundFile({ ...file, holdout: "H2" }, campaign, leads).join()).toContain("SPOT holdout");
    expect(validateRoundFile({ ...file, approvedBy: "LINA" as "USER" }, campaign, leads).join()).toContain("user approves");
  });
});

describe("runner refusals", () => {
  test("runs only when committed, with its share, an approved audit, after its slice, once", () => {
    expect(runnerRefusals(ready, campaign)).toEqual([]);
    expect(runnerRefusals({ ...ready, commit: undefined }, campaign).join()).toContain("committed");
    // Another committed file already spent round 1's share.
    expect(runnerRefusals({ ...ready, alphaLedger: [{ market: "FUTURES", campaignId: "c-futures-1", round: 1, share: 0.0125 }] }, campaign).join()).toContain("already spent");
    expect(runnerRefusals({ ...ready, alphaLedger: [{ market: "FUTURES", campaignId: "c-futures-1", round: 2, share: 0.0125 }] }, campaign)).toEqual([]);
    expect(runnerRefusals({ ...ready, alphaLedger: [{ market: "FUTURES", campaignId: "c-futures-0", round: 1, share: 0.0125 }, { market: "FUTURES", campaignId: "c-futures-2", round: 1, share: 0.0125 }] }, campaign).join()).toContain("lifetime");
    expect(runnerRefusals({ ...ready, registry: { problems: ["no approval"] } }, campaign).join()).toContain("audit: no approval");
    expect(runnerRefusals({ ...ready, fileProblems: ["hash does not match"] }, campaign).join()).toContain("hash does not match");
    expect(runnerRefusals({ ...ready, today: "2027-12-14" }, campaign).join()).toContain("after its slice");
    expect(runnerRefusals({ ...ready, commit: { hash: COMMIT, date: "2027-12-01" } }, campaign).join()).toContain("past its slice's end");
    expect(runnerRefusals({ ...ready, ran: true }, campaign).join()).toContain("runs once");
  });
});

describe("decisions", () => {
  const days = (edge: number, count: number) => {
    const start = Date.parse("2027-07-05T00:00:00Z");
    return Array.from({ length: count }, (_, i) => {
      const z = edge + (random() - 0.5) * 0.03;
      return { day: new Date(start + i * 86_400_000).toISOString().slice(0, 10), x: z, z, d: z };
    });
  };
  const slice = (id: string, list: MemberSlice["days"]): MemberSlice => ({ id, days: list, refusedDays: 0, unloggedShare: 0, exposedAfterCommitShare: 0 });

  test("a strong planted edge confirms; a null and a thin sample do not", () => {
    const [strong, none] = file.members;
    const decisions = judgeRound(file, [slice(strong.id, days(0.012, 160)), slice(none.id, days(0, 160))], 0.0125);
    expect(decisions[0].confirmed).toBe(true);
    expect(decisions[1].confirmed).toBe(false);
    const thin = judgeRound(file, [slice(strong.id, days(0.012, 30)), slice(none.id, [])], 0.0125);
    expect(thin[0].confirmed).toBe(false);
    expect(thin[0].reasons.join()).toContain("fewer than 40");
    const handed = handOffs(file, decisions, "PROSPECTIVE", "2027-12-20");
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatchObject({ behaviour: strong.id, validity: "CONFIRMED", implementability: "UNTESTED" });
    expect(handOffs(file, decisions, "RETROSPECTIVE", "2027-12-20")[0].forwardTestNeeds).toContain("later PROSPECTIVE");
  });

  test("Quinn reports after the slice on handed-off behaviours; cost reports lower a direction", () => {
    const [handed] = handOffs(file, [{ id: file.members[0].id, p: 0.001, holm: true, confirmed: true, reasons: [] }], "PROSPECTIVE", "2027-12-20");
    const report = { id: "q-1", behaviour: handed.behaviour, round: file.id, reason: "HIGH_COSTS" as const, notes: "slippage", writtenOn: "2027-12-21" };
    expect(validateQuinnReport(report, handed, "2027-12-14")).toEqual([]);
    expect(validateQuinnReport({ ...report, writtenOn: "2027-12-10" }, handed, "2027-12-14").join()).toContain("after");
    expect(validateQuinnReport(report, undefined, "2027-12-14").join()).toContain("handed off");
    const feedback = costFeedback([report, { ...report, id: "q-2", reason: "STATISTICAL_FAILURE" }], new Map([[handed.behaviour, spec(5)]]));
    expect(feedback.get(directionOf(spec(5)))).toBe(1);
  });
});
