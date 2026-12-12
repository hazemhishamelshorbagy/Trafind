/**
 * What: Tests Lina's smoke batch offline: the committed plan and campaign pass their checks and
 * a tampered plan is refused; the batch registers and runs each hypothesis exactly once, even
 * when repeated; portion A alone is measured.
 * Why: Phase C4 runs on the real ledger once; these show the runner before that run.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  behaviourSpecId,
  findMeasurementBlock,
  Journal,
  MemoryJournalStorage,
  MemoryLedger,
  MemoryResultStore,
  measureBehaviourSpec,
  splitRoot,
  unitKey,
  validateCampaign,
  DISCOVERY_BLOCKS,
  type BehaviourSpec,
  type CampaignFile,
  type Candle,
} from "@trafind/trading-core";
import { CAMPAIGNS_DIR, measureOnPortion, runSmoke, unitsByBlock, validateSmokePlan, type BlockPanel, type SmokePlan } from "../lina-smoke.js";

const campaign = JSON.parse(readFileSync(join(CAMPAIGNS_DIR, "c-futures-1.json"), "utf8")) as CampaignFile;
const plan = JSON.parse(readFileSync(join(CAMPAIGNS_DIR, "c-futures-1-smoke.json"), "utf8")) as SmokePlan;
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const HOUR = 3_600_000;

/** A seeded random walk of hourly candles from 35 days before the block to its end. */
function panels(blocks: number[], coins: number): BlockPanel[] {
  let state = 12345;
  const random = () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  return blocks.map((block) => {
    const start = Date.parse(`${DISCOVERY_BLOCKS[block].start}T00:00:00Z`) - 35 * 24 * HOUR;
    const end = Date.parse(`${DISCOVERY_BLOCKS[block].end}T00:00:00Z`);
    return {
      block,
      series: Array.from({ length: coins }, (_, c) => {
        const candles: Candle[] = [];
        let price = 100 + c;
        for (let time = start; time < end; time += HOUR) {
          const open = price;
          price = Math.max(1, price * (1 + (random() - 0.5) * 0.02));
          candles.push({ openTime: new Date(time), closeTime: new Date(time + HOUR - 1), open, high: Math.max(open, price) * 1.002, low: Math.min(open, price) * 0.998, close: price, volume: 1000 + random() * 100 });
        }
        return { symbol: `C${c}USDT`, candles, funding: [] as [number, number][] };
      }),
    };
  });
}

const spec = (n: number, side: "long" | "short"): BehaviourSpec => ({
  version: 1,
  market: "USD_M_FUTURES",
  candles: "1h",
  scope: { universe: "study-8-top-20" },
  side,
  horizon: 3,
  factors: [[{ when: { cmp: ">", left: { in: "return", n }, right: { const: 0.01 } } }]],
  measurement: findMeasurementBlock("m-futures-net-v2")!,
});

describe("plan and campaign", () => {
  test("the committed campaign and smoke plan pass their checks", () => {
    expect(validateCampaign(campaign, [])).toEqual([]);
    expect(validateSmokePlan(plan, campaign)).toEqual([]);
    expect(plan.hypotheses).toHaveLength(12);
  });

  test("a tampered plan is refused", () => {
    const changed = structuredClone(plan);
    changed.hypotheses[0].spec.horizon = 6;
    expect(validateSmokePlan(changed, campaign).join()).toContain("its id is not the id of its spec");
    const loose = structuredClone(plan);
    loose.hypotheses[1].spec.measurement = { ...loose.hypotheses[1].spec.measurement, denominatorFloor: 0.01 };
    loose.hypotheses[1].id = behaviourSpecId(loose.hypotheses[1].spec);
    expect(validateSmokePlan(loose, campaign).join()).toContain("not the frozen");
    expect(validateSmokePlan({ ...plan, limits: { ...plan.limits, dataRequests: 1 } }, campaign).join()).toContain("no data requests");
  });
});

describe("the batch", () => {
  const data = panels([4, 5, 6, 7], 4);
  const hypotheses = [spec(2, "long"), spec(3, "short"), spec(5, "long")].map((s, i) => ({ id: behaviourSpecId(s), name: `h${i}`, spec: s }));
  const small: SmokePlan = { ...plan, hypotheses, limits: { ...plan.limits, estimateMinutesPerRun: 5 } };

  test("registers and runs each hypothesis once, also when repeated", async () => {
    const storage = new MemoryJournalStorage();
    const ledger = new MemoryLedger(campaign.id, { trials: 12, executions: 12, runtime: 60 });
    const results = new MemoryResultStore();
    let clock = Date.parse("2026-12-13T00:00:00Z");
    const deps = { panels: data, ledger, journal: new Journal(storage), results, holder: "test", now: () => (clock += 1000), log: () => {} };
    const first = await runSmoke(small, campaign, COMMIT, deps);
    expect(first.registered).toBe(3);
    expect(first.invariants).toEqual([]);
    expect(first.budget).toMatchObject({ trials: 3, executions: 3, overdrawn: false });
    expect(first.hypotheses.every((h) => h.state === "READY" && typeof h.p === "number")).toBe(true);
    const lines = storage.text.split("\n").filter(Boolean).length;
    const again = await runSmoke(small, campaign, COMMIT, deps);
    expect(again.registered).toBe(3);
    expect(again.budget).toMatchObject({ trials: 3, executions: 3 });
    expect(again.hypotheses.map((h) => h.p)).toEqual(first.hypotheses.map((h) => h.p));
    // Only the new fence line was written.
    expect(storage.text.split("\n").filter(Boolean).length).toBe(lines + 1);
    expect(again.invariants).toEqual([]);
  });

  test("measures portion A alone", () => {
    const s = spec(2, "long");
    const split = splitRoot("seed", behaviourSpecId(s), "FUTURES", unitsByBlock(data));
    const a = new Set(split.a);
    const content = measureOnPortion(s, data, a);
    const block = data[0];
    const onlyA = block.series.filter(({ symbol }) => a.has(unitKey(block.block, symbol)));
    const direct = measureBehaviourSpec(s, onlyA, { period: DISCOVERY_BLOCKS[block.block] });
    expect(content.days.filter(({ day }) => day < DISCOVERY_BLOCKS[5].start)).toEqual(direct.days);
    expect(onlyA.length).toBe(2);
  });
});
