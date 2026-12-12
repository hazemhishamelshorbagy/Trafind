/**
 * What: Tests the pure parts of Lina's loop: the proposers, the batch's slots per direction, the
 * stop rules (every limit, OVERDRAWN, the K batches), limit raises, and the recorder's new lines.
 * Why: Phase C5a must stop on every limit and start nothing while OVERDRAWN.
 */
import { describe, expect, test } from "vitest";
import {
  batchCapacity,
  batchSlots,
  behaviourSpecId,
  checkInvariants,
  directionOf,
  emptyLedger,
  findMeasurementBlock,
  gridProposals,
  Journal,
  LinaRecorder,
  loopStop,
  MemoryJournalStorage,
  MemoryLedger,
  MemoryResultStore,
  mutatedHorizon,
  mutationProposals,
  outcomeOf,
  validateBehaviourSpec,
  validateLimitsFile,
  type DirectionRecord,
} from "../src/index.js";

const base = { market: "USD_M_FUTURES" as const, scope: { universe: "study-8-top-20" }, measurement: findMeasurementBlock("m-futures-net-v2")! };
const record = (direction: string, trials = 0, leads = 0): DirectionRecord => ({ direction, trials, leads, inconclusive: 0, rejected: trials - leads, costFeedback: 0 });

describe("proposers", () => {
  test("grid-v1 proposes valid, distinct roots in a fixed order", () => {
    const grid = gridProposals(base);
    expect(grid.length).toBeGreaterThanOrEqual(30);
    for (const { spec } of grid) expect(validateBehaviourSpec(spec)).toEqual([]);
    expect(new Set(grid.map(({ spec }) => behaviourSpecId(spec))).size).toBe(grid.length);
    expect(gridProposals(base).map(({ spec }) => behaviourSpecId(spec))).toEqual(grid.map(({ spec }) => behaviourSpecId(spec)));
    expect(new Set(grid.map(({ spec }) => directionOf(spec))).size).toBeGreaterThanOrEqual(6);
  });

  test("mutation-v1 gives each lead root one descendant with another horizon", () => {
    const [root, other] = gridProposals(base);
    const specs = new Map([
      [behaviourSpecId(root.spec), { spec: root.spec, name: root.name, kind: "root" }],
      [behaviourSpecId(other.spec), { spec: other.spec, name: other.name, kind: "root" }],
    ]);
    const summary = (id: string, state: string) => ({ id, state, direction: "d", eventDays: 500, meanExcess: 0.01, p: 0.001 });
    const out = mutationProposals([summary(behaviourSpecId(root.spec), "LEAD"), summary(behaviourSpecId(other.spec), "REJECTED")], specs);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "descendant", proposer: "mutation-v1", parent: behaviourSpecId(root.spec), change: `horizon 6 to 12` });
    expect(out[0].spec.horizon).toBe(12);
    expect(mutatedHorizon(24)).toBe(12);
  });
});

describe("batch slots", () => {
  test("untried directions come first, at most a quarter of the batch each", () => {
    const slots = batchSlots([record("tried", 12, 3), record("a"), record("b"), record("c"), record("d"), record("e")], new Map([["tried", 9], ["a", 9], ["b", 9], ["c", 9], ["d", 9], ["e", 9]]), 12);
    expect(slots.get("tried")).toBeUndefined();
    expect([...slots.values()].every((n) => n <= 3)).toBe(true);
    expect([...slots.values()].reduce((a, b) => a + b, 0)).toBe(12);
  });

  test("leftover goes to tried directions by weight; no more than their proposals", () => {
    const slots = batchSlots([record("good", 12, 4), record("bad", 12, 0), record("new")], new Map([["good", 9], ["bad", 9], ["new", 1]]), 12);
    expect(slots.get("new")).toBe(1);
    expect(slots.get("good")).toBe(3);
    expect(slots.get("bad")).toBe(3);
    const fewer = batchSlots([record("good", 12, 4), record("bad", 12, 0)], new Map([["good", 9], ["bad", 9]]), 6);
    expect(fewer.get("good")! >= fewer.get("bad")!).toBe(true);
  });
});

describe("stop rules", () => {
  const ledger = (limits = { trials: 24, executions: 24, runtime: 120 }) => emptyLedger("c", limits);

  test("stops on every limit, OVERDRAWN and the K batches", () => {
    expect(loopStop(ledger(), 1, 8, 5)).toBeUndefined();
    expect(loopStop({ ...ledger(), overdrawn: true }, 1, 8, 5)).toContain("OVERDRAWN");
    expect(loopStop(ledger(), 8, 8, 5)).toContain("batches");
    expect(loopStop(ledger({ trials: 0, executions: 5, runtime: 60 }), 1, 8, 5)).toContain("trial");
    expect(loopStop(ledger({ trials: 5, executions: 0, runtime: 60 }), 1, 8, 5)).toContain("execution");
    expect(loopStop(ledger({ trials: 5, executions: 5, runtime: 4 }), 1, 8, 5)).toContain("runtime");
    expect(batchCapacity(ledger({ trials: 30, executions: 7, runtime: 60 }), 12, 5)).toBe(7);
    expect(batchCapacity(ledger({ trials: 30, executions: 30, runtime: 22 }), 12, 5)).toBe(4);
  });

  test("outcomes: too few event-days is INCONCLUSIVE", () => {
    expect(outcomeOf({ failed: false, lead: false, eventDays: 50 })).toBe("INCONCLUSIVE");
    expect(outcomeOf({ failed: false, lead: false, eventDays: 500 })).toBe("REJECTED");
    expect(outcomeOf({ failed: false, lead: true, eventDays: 500 })).toBe("LEAD");
    expect(outcomeOf({ failed: true, lead: false, eventDays: 500 })).toBe("FAILED");
  });

  test("a limits file only rises, only by the user, with no data requests", () => {
    const campaign = { id: "c-futures-1", limits: { trials: 12, executions: 12, runtimeMinutes: 60 } };
    const raise = { trials: 96, executions: 96, runtimeMinutes: 480, dataRequests: 0, approvedBy: "USER" as const, approvedOn: "2026-12-13", reason: "C5a" };
    expect(validateLimitsFile({ campaign: campaign.id, raises: [raise] }, campaign)).toEqual([]);
    expect(validateLimitsFile({ campaign: campaign.id, raises: [{ ...raise, trials: 10 }] }, campaign).join()).toContain("never lowered");
    expect(validateLimitsFile({ campaign: campaign.id, raises: [{ ...raise, approvedBy: "LINA" as "USER" }] }, campaign).join()).toContain("only the user");
    expect(validateLimitsFile({ campaign: campaign.id, raises: [{ ...raise, dataRequests: 1 }] }, campaign).join()).toContain("no data requests");
  });
});

describe("recorder lines", () => {
  test("raises limits and notes batches once; OVERDRAWN stays; invariants hold", async () => {
    const storage = new MemoryJournalStorage();
    const ledger = new MemoryLedger("c", { trials: 1, executions: 1, runtime: 5 });
    const recorder = new LinaRecorder({ journal: new Journal(storage), ledger, results: new MemoryResultStore() }, "test");
    await recorder.start(0);
    expect(await recorder.raiseLimits("limits:1", { trials: 10, executions: 10, runtime: 50 }, { approvedBy: "USER" })).toBe("WRITTEN");
    expect(await recorder.raiseLimits("limits:1", { trials: 10, executions: 10, runtime: 50 }, {})).toBe("ALREADY");
    await expect(recorder.raiseLimits("limits:2", { trials: 5, executions: 10, runtime: 50 }, {})).rejects.toThrow("never fall");
    expect(ledger.state.limits).toEqual({ trials: 10, executions: 10, runtime: 50 });
    expect(await recorder.note("batch:b1", "BATCH", { batch: "b1" })).toBe("WRITTEN");
    expect(await recorder.note("batch:b1", "BATCH", { batch: "b1" })).toBe("ALREADY");
    ledger.state.overdrawn = true;
    await recorder.raiseLimits("limits:3", { trials: 20, executions: 20, runtime: 100 }, {});
    expect(ledger.state.overdrawn).toBe(true);
    expect(checkInvariants(new Journal(storage).lines(), ledger.state)).toEqual([]);
  });
});
