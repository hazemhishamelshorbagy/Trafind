/**
 * What: Tests Lina's lineage, data split, pre-screen and directions (phase C2).
 * Why: Revision 5 lists what C2 must prove: the split is reproducible from the seed and root id;
 * it is balanced in every block; descendants are restricted as in section 7; a direction closes
 * at 24 hypotheses and two batches without a lead; only the user reopens one.
 */
import { describe, expect, test } from "vitest";
import {
  allocateDirections,
  allowedUnits,
  assertTransition,
  assetMonthUnits,
  behaviourSpecId,
  campaignSeed,
  canTransition,
  directionClosure,
  directionOf,
  DISCOVERY_BLOCKS,
  findMeasurementBlock,
  informationDate,
  isDirectionClosed,
  jaccard,
  preScreen,
  seededRandom,
  specEventCounter,
  splitRoot,
  summarizeForProposer,
  unitBlock,
  validateReopening,
  verifySplit,
  type BehaviourSpec,
  type Candle,
  type DirectionClosure,
  type DirectionReopening,
  type PreScreenInput,
  type RootRecord,
  type SpecSeries,
} from "../src/index.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const seed = campaignSeed("c-futures-1", COMMIT);
const universe: Record<number, string[]> = Object.fromEntries(
  DISCOVERY_BLOCKS.map((_, block) => [block, Array.from({ length: 19 + (block % 3) }, (_, k) => `C${block}${k}USDT`)]),
);

function spec(change: Partial<BehaviourSpec> = {}): BehaviourSpec {
  return {
    version: 1,
    market: "USD_M_FUTURES",
    candles: "1h",
    scope: { universe: "top-20-futures-volume" },
    side: "long",
    horizon: 6,
    factors: [[{ when: { cmp: "<", left: { in: "return", n: 6 }, right: { const: -0.03 } } }]],
    measurement: findMeasurementBlock("m-futures-net-v2")!,
    ...change,
  };
}

describe("data split", () => {
  test("is reproducible from the seed and root id, and changes with either", () => {
    const one = splitRoot(seed, "h-aaaaaaaaaaaa", "FUTURES", universe);
    expect(splitRoot(seed, "h-aaaaaaaaaaaa", "FUTURES", universe)).toEqual(one);
    expect(verifySplit(one, universe)).toBe(true);
    expect(verifySplit({ ...one, a: [...one.b], b: [...one.a] }, universe)).toBe(false);
    expect(splitRoot(seed, "h-bbbbbbbbbbbb", "FUTURES", universe).a).not.toEqual(one.a);
    expect(splitRoot(campaignSeed("c-futures-2", COMMIT), "h-aaaaaaaaaaaa", "FUTURES", universe).a).not.toEqual(one.a);
    expect(() => campaignSeed("c-futures-1", "abc")).toThrow("40-hex");
  });

  test("is balanced in every block: half rounded up to A, no unit in both", () => {
    for (const rootId of ["h-aaaaaaaaaaaa", "h-111111111111", "h-9f9f9f9f9f9f"]) {
      const { a, b } = splitRoot(seed, rootId, "FUTURES", universe);
      expect(new Set([...a, ...b]).size).toBe(a.length + b.length);
      DISCOVERY_BLOCKS.forEach((_, block) => {
        const inA = a.filter((unit) => unitBlock(unit) === block).length;
        const inB = b.filter((unit) => unitBlock(unit) === block).length;
        expect(inA + inB).toBe(universe[block].length);
        expect(inA).toBe(Math.ceil(universe[block].length / 2));
      });
    }
  });

  test("single-asset units are the months of each block", () => {
    expect(assetMonthUnits(0)).toHaveLength(12);
    expect(assetMonthUnits(4)[0]).toBe("4/2024-12");
    expect(assetMonthUnits(7).at(-1)).toBe("7/2026-12");
    const months = Object.fromEntries(DISCOVERY_BLOCKS.map((_, block) => [block, assetMonthUnits(block).map((unit) => unit.split("/")[1])]));
    const { a, b } = splitRoot(seed, "h-aaaaaaaaaaaa", "SPOT", months);
    expect(a.length + b.length).toBe(Object.values(months).flat().length);
  });

  test("an assignment is fairly random across roots: each unit lands in A about half the time", () => {
    const counts = new Map<string, number>();
    const roots = 400;
    for (let r = 0; r < roots; r++) {
      for (const unit of splitRoot(seed, `h-${r.toString(16).padStart(12, "0")}`, "FUTURES", { 0: universe[0] }).a) {
        counts.set(unit, (counts.get(unit) ?? 0) + 1);
      }
    }
    for (const count of counts.values()) expect(Math.abs(count / roots - 0.5)).toBeLessThan(0.12);
  });
});

describe("inheritance (section 7)", () => {
  const rootA: RootRecord = { split: splitRoot(seed, "h-aaaaaaaaaaaa", "FUTURES", universe), measured: true };
  const rootB: RootRecord = { split: splitRoot(seed, "h-bbbbbbbbbbbb", "FUTURES", universe), measured: true };

  test("a root uses its A; its retry or any descendant uses B once; after that nothing", () => {
    expect(allowedUnits("root", [rootA], new Set())).toEqual({ units: rootA.split.a, usesRetryOf: [] });
    expect(allowedUnits("descendant", [rootA], new Set())).toEqual({ units: rootA.split.b, usesRetryOf: ["h-aaaaaaaaaaaa"] });
    expect(allowedUnits("descendant", [{ ...rootA, retryUsedBy: "h-cccccccccccc" }], new Set())).toHaveProperty("deferred");
    expect(allowedUnits("descendant", [{ ...rootA, measured: false }], new Set())).toHaveProperty("deferred");
  });

  test("a combination uses B1 ∩ B2, about a quarter of the units, and both retries", () => {
    const allowed = allowedUnits("combination", [rootA, rootB], new Set());
    if (!("units" in allowed)) throw new Error("expected units");
    const all = Object.values(universe).flat().length;
    expect(allowed.units.length / all).toBeGreaterThan(0.15);
    expect(allowed.units.length / all).toBeLessThan(0.35);
    for (const unit of allowed.units) {
      expect(rootA.split.b).toContain(unit);
      expect(rootB.split.b).toContain(unit);
    }
    expect(allowed.usesRetryOf).toEqual(["h-aaaaaaaaaaaa", "h-bbbbbbbbbbbb"]);
    expect(allowedUnits("combination", [rootA, { ...rootB, retryUsedBy: "h-x" }], new Set())).toHaveProperty("deferred");
  });

  test("a unit measured by the lineage is never measured again by it", () => {
    const measured = new Set(rootA.split.b.slice(0, 10));
    const allowed = allowedUnits("descendant", [rootA], measured);
    if (!("units" in allowed)) throw new Error("expected units");
    for (const unit of measured) expect(allowed.units).not.toContain(unit);
    expect(allowed.units).toHaveLength(rootA.split.b.length - 10);
  });

  test("the information date is the latest of sources, parents and measured days", () => {
    expect(informationDate([{ date: "2026-11-01" }], ["2026-12-01"], ["2026-12-10"])).toBe("2026-12-10");
    expect(() => informationDate([{ date: "Dec 1" }], [], [])).toThrow("Not a date");
  });
});

describe("lifecycle", () => {
  test("follows section 8 and has no way back", () => {
    expect(canTransition("PROPOSED", "READY")).toBe(true);
    expect(canTransition("RUNNING", "LEAD")).toBe(true);
    expect(canTransition("LEAD", "FROZEN")).toBe(true);
    expect(canTransition("FROZEN", "CONFIRMING")).toBe(true);
    expect(canTransition("CONFIRMING", "CONFIRMED")).toBe(true);
    expect(canTransition("CONFIRMED", "HANDED_OFF")).toBe(true);
    expect(canTransition("REJECTED", "RUNNING")).toBe(false);
    expect(canTransition("CONFIRMING", "ABANDONED")).toBe(false);
    expect(canTransition("LEAD", "CONFIRMED")).toBe(false);
    expect(() => assertTransition("NOT_CONFIRMED", "CONFIRMED")).toThrow("cannot go");
  });
});

describe("directions", () => {
  test("a direction is its market, timeframe, input group and scope", () => {
    expect(directionOf(spec())).toBe("USD_M_FUTURES/1h/price/universe");
    const mixed = spec({
      factors: [[{ when: { and: [
        { cmp: ">", left: { in: "rel_volume", n: 20 }, right: { const: 2 } },
        { cmp: ">", left: { in: "funding_last" }, right: { const: 0 } },
      ] } }]],
    });
    expect(directionOf(mixed)).toBe("USD_M_FUTURES/1h/funding+volume/universe");
  });

  test("closes at 24 registered hypotheses and two batches in a row without a lead", () => {
    const batch = (registered: number, leads = 0) => ({ registered, leads });
    expect(directionClosure("d", [batch(12, 1), batch(12)], "2027-01-01")).toBeUndefined();
    expect(directionClosure("d", [batch(10), batch(10)], "2027-01-01")).toBeUndefined();
    expect(directionClosure("d", [batch(12), batch(6), batch(6, 1)], "2027-01-01")).toBeUndefined();
    const closed = directionClosure("d", [batch(12, 1), batch(6), batch(0), batch(6)], "2027-01-01");
    expect(closed).toMatchObject({ direction: "d", trials: 24, leads: 1, rulesVersion: "lina-rules-v3" });
  });

  test("only the user reopens, by a committed record citing new evidence", () => {
    const closure: DirectionClosure = { direction: "d", rulesVersion: "lina-rules-v2", trials: 24, leads: 0, reason: "", closedOn: "2027-01-01" };
    const reopening: DirectionReopening = {
      direction: "d", by: "USER", commit: COMMIT, reopenedOn: "2027-02-01",
      evidence: { kind: "NEW_REPORT", reportId: "mira-77", reportDate: "2027-01-20" },
    };
    expect(validateReopening(reopening, closure)).toEqual([]);
    expect(validateReopening({ ...reopening, by: "LINA" }, closure).join()).toContain("only the user");
    expect(validateReopening({ ...reopening, commit: "pending" }, closure).join()).toContain("committed");
    expect(validateReopening({ ...reopening, evidence: { kind: "NEW_REPORT", reportId: "mira-1", reportDate: "2026-12-01" } }, closure).join()).toContain("after the closure");
    expect(validateReopening({ ...reopening, evidence: { kind: "NEW_DATA", description: " " } }, closure).join()).toContain("described");
    expect(isDirectionClosed([closure], [])).toBe(true);
    expect(isDirectionClosed([closure], [{ ...reopening, by: "LINA" }])).toBe(true);
    expect(isDirectionClosed([closure], [reopening])).toBe(false);
    expect(isDirectionClosed([closure, { ...closure, closedOn: "2027-03-01" }], [reopening])).toBe(true);
  });

  test("allocation: untried first, and no direction above 25% of what remains", () => {
    const record = (direction: string, trials: number, leads = 0) => ({ direction, trials, leads, inconclusive: 0, rejected: trials - leads, costFeedback: 0 });
    const untried = allocateDirections([record("a", 0), record("b", 12, 3), record("c", 0)], 100);
    expect([...untried.keys()].sort()).toEqual(["a", "c"]);
    for (const share of untried.values()) expect(share).toBeLessThanOrEqual(25 + 1e-9);
    const tried = allocateDirections([record("a", 12, 4), record("b", 12), record("c", 12), record("d", 12), record("e", 12, 1)], 100);
    for (const share of tried.values()) expect(share).toBeLessThanOrEqual(25 + 1e-9);
    expect(tried.get("a")!).toBeGreaterThan(tried.get("b")!);
    expect([...tried.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
  });
});

describe("pre-screen", () => {
  const HOUR = 3_600_000;
  const start = Date.parse("2024-01-01T00:00:00Z");
  const series: SpecSeries[] = ["AUSDT", "BUSDT", "CUSDT"].map((symbol, s) => {
    const random = seededRandom(s + 1);
    let price = 100;
    const candles: Candle[] = Array.from({ length: 600 }, (_, i) => {
      const open = price;
      price = open * (1 + (random() - 0.5) * 0.04);
      const openTime = new Date(start + i * HOUR);
      return { openTime, closeTime: new Date(openTime.getTime() + HOUR - 1), open, high: Math.max(open, price) * 1.002, low: Math.min(open, price) * 0.998, close: price, volume: 100 + 500 * random() };
    });
    return { symbol, candles, funding: [], openInterest: [] };
  });
  const units: Record<number, string[]> = { 3: ["AUSDT", "BUSDT", "CUSDT"] };
  const root: RootRecord = { split: splitRoot(seed, "h-aaaaaaaaaaaa", "FUTURES", units), measured: false };
  const unitOf = (symbol: string) => `3/${symbol}`;

  const input = (change: Partial<PreScreenInput> = {}): PreScreenInput => ({
    spec: spec({ factors: [[{ when: { cmp: "<", left: { in: "return", n: 2 }, right: { const: -0.005 } } }]] }),
    lineage: { kind: "root", roots: [root], measuredByLineage: new Set(), parents: [] },
    earlier: [],
    missingData: () => [],
    sample: series,
    events: (s) => specEventCounter(s, series, unitOf),
    directionClosed: () => false,
    minEventDays: 5,
    ...change,
  });

  test("a well-formed root with enough events is READY on its A", () => {
    const result = preScreen(input());
    expect(result.state).toBe("READY");
    expect(result.units).toEqual(root.split.a);
    expect(result.eventDays).toBeGreaterThanOrEqual(5);
  });

  test("each check gives its state, in section 8's order", () => {
    expect(preScreen(input({ spec: { ...spec(), horizon: 5 } })).state).toBe("REFUSED");
    expect(preScreen(input({ missingData: () => ["no open interest for AUSDT"] })).reasons[0]).toContain("data:");
    const ready = input().spec as BehaviourSpec;
    expect(preScreen(input({ earlier: [{ id: behaviourSpecId(ready), spec: ready, events: new Set() }] })).state).toBe("DUPLICATE");
    const near = spec({ factors: [[{ when: { cmp: "<", left: { in: "return", n: 2 }, right: { const: -0.0049 } } }]] });
    const nearEvents = specEventCounter(near, series, unitOf).eventSet();
    expect(jaccard(nearEvents, specEventCounter(ready, series, unitOf).eventSet())).toBeGreaterThan(0.8);
    expect(preScreen(input({ earlier: [{ id: "h-000000000001", spec: near, events: nearEvents }] })).state).toBe("NEAR_DUPLICATE");
    expect(preScreen(input({ minEventDays: 10_000 })).state).toBe("DEFERRED_SAMPLE");
    expect(preScreen(input({ directionClosed: () => true })).state).toBe("DIRECTION_CLOSED");
  });

  test("a descendant must state a material change, and its units are the root's B", () => {
    const measuredRoot = { ...root, measured: true };
    const parent = input().spec as BehaviourSpec;
    const child = spec({ factors: [[{ when: { cmp: "<", left: { in: "return", n: 3 }, right: { const: -0.01 } } }]] });
    const lineage = { kind: "descendant" as const, roots: [measuredRoot], measuredByLineage: new Set(root.split.a), parents: [parent] };
    expect(preScreen(input({ spec: child, lineage })).reasons[0]).toContain("must state what changed");
    expect(preScreen(input({ spec: parent, lineage: { ...lineage, change: "none" } })).reasons[0]).toContain("equals a parent");
    const ready = preScreen(input({ spec: child, lineage: { ...lineage, change: "3-candle return, -1%" } }));
    expect(ready.state).toBe("READY");
    expect(ready.units).toEqual(root.split.b);
    expect(ready.usesRetryOf).toEqual(["h-aaaaaaaaaaaa"]);
  });

  test("a proposer reads hypothesis-level summaries only", () => {
    const summary = summarizeForProposer({
      id: "h-aaaaaaaaaaaa", state: "REJECTED", direction: "d", eventDays: 120, meanExcess: -0.001, p: 0.4,
      perUnit: { "3/AUSDT": { eventDays: 40, meanExcess: 0.01 } },
    });
    expect(Object.keys(summary).sort()).toEqual(["direction", "eventDays", "id", "meanExcess", "p", "state"]);
    expect(JSON.stringify(summary)).not.toContain("AUSDT");
  });
});
