/**
 * What: Tests Lina's loop offline on synthetic candles with memory stores: it stops on the trial
 * limit and on the K batches, starts nothing while OVERDRAWN, closes a direction, raises limits
 * from the user's file, and repeating it registers and runs nothing twice.
 * Why: Phase C5a's pass rules: stops on every limit; OVERDRAWN blocks new work.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  DISCOVERY_BLOCKS,
  findMeasurementBlock,
  Journal,
  LINA_RULES,
  MemoryJournalStorage,
  MemoryLedger,
  MemoryResultStore,
  type CampaignFile,
  type Candle,
} from "@trafind/trading-core";
import { runLoop, type LoopDeps } from "../lina-loop.js";
import { CAMPAIGNS_DIR, type BlockPanel } from "../lina-smoke.js";

const HOUR = 3_600_000;
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const campaign = JSON.parse(readFileSync(join(CAMPAIGNS_DIR, "c-futures-1.json"), "utf8")) as CampaignFile;
const base = { market: "USD_M_FUTURES" as const, scope: { universe: "study-8-top-20" }, measurement: findMeasurementBlock("m-futures-net-v2")! };

function panels(blocks: number[], coins: number): BlockPanel[] {
  let state = 777;
  const random = () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  return blocks.map((block) => {
    const start = Date.parse(`${DISCOVERY_BLOCKS[block].start}T00:00:00Z`) - 35 * 24 * HOUR;
    const end = Date.parse(`${DISCOVERY_BLOCKS[block].end}T00:00:00Z`);
    return {
      block,
      series: Array.from({ length: coins }, (_, c) => {
        const candles: Candle[] = [];
        const funding: [number, number][] = [];
        let price = 100 + c;
        for (let time = start; time < end; time += HOUR) {
          const open = price;
          price = Math.max(1, price * (1 + (random() - 0.5) * 0.03));
          candles.push({ openTime: new Date(time), closeTime: new Date(time + HOUR - 1), open, high: Math.max(open, price) * 1.003, low: Math.min(open, price) * 0.997, close: price, volume: 1000 * (0.2 + random() * 2) });
          if (time % (8 * HOUR) === 0) funding.push([time, (random() - 0.5) * 0.002]);
        }
        return { symbol: `C${c}USDT`, candles, funding };
      }),
    };
  });
}

const data = panels([6, 7], 4);

function setup(limits: { trials: number; executions: number; runtime: number }) {
  const storage = new MemoryJournalStorage();
  const ledger = new MemoryLedger(campaign.id, limits);
  const results = new MemoryResultStore();
  let clock = Date.parse("2026-12-13T00:00:00Z");
  const alerts: string[] = [];
  const deps: LoopDeps = {
    panels: data,
    ledger,
    journal: new Journal(storage),
    results,
    holder: "test",
    now: () => (clock += 1000),
    today: () => "2026-12-13",
    log: () => {},
    alert: (_key, title) => alerts.push(title),
  };
  const lines = () => new Journal(storage).lines();
  return { deps, ledger, lines, alerts };
}

const options = { campaignCommit: COMMIT, base, estimateMinutes: 5, maxBatches: Number.POSITIVE_INFINITY };

describe("Lina's loop", () => {
  test("stops on the trial limit, and a repeat registers and runs nothing", async () => {
    const { deps, lines } = setup({ trials: 5, executions: 5, runtime: 60 });
    const first = await runLoop(campaign, deps, options);
    expect(first.batches).toHaveLength(1);
    expect(first.batches[0].hypotheses).toHaveLength(5);
    expect(first.stoppedBecause).toContain("no trial");
    expect(first.invariants).toEqual([]);
    const count = lines().length;
    const again = await runLoop(campaign, deps, options);
    expect(again.batches).toHaveLength(0);
    expect(lines().filter(({ type }) => type === "REG")).toHaveLength(5);
    // Only the new fence line.
    expect(lines().length).toBe(count + 1);
    expect(again.invariants).toEqual([]);
  }, 300_000);

  test("starts nothing while OVERDRAWN", async () => {
    const { deps, ledger, lines } = setup({ trials: 50, executions: 50, runtime: 500 });
    ledger.state.overdrawn = true;
    const report = await runLoop(campaign, deps, options);
    expect(report.stoppedBecause).toContain("OVERDRAWN");
    expect(lines().filter(({ type }) => type === "REG")).toHaveLength(0);
  });

  test("stops after the K batches, shares slots, closes a dead direction", async () => {
    const { deps, lines } = setup({ trials: 50, executions: 50, runtime: 500 });
    const small = { ...campaign, batches: 3, maxBatchSize: 4 };
    // The rules type fixes 24; a smaller number lets a short test reach a closure.
    const rules = { ...LINA_RULES, directions: { ...LINA_RULES.directions, closeAfterHypotheses: 2 } } as unknown as typeof LINA_RULES;
    const report = await runLoop(small, deps, options, rules);
    expect(report.batches.map(({ batch }) => batch)).toEqual(["c-futures-1-b1", "c-futures-1-b2", "c-futures-1-b3"]);
    expect(report.stoppedBecause).toContain("batches");
    for (const batch of report.batches) {
      const per = new Map<string, number>();
      for (const h of batch.hypotheses) per.set(h.direction, (per.get(h.direction) ?? 0) + 1);
      // A quarter of 4 is one slot per direction.
      expect([...per.values()].every((n) => n === 1)).toBe(true);
    }
    const closes = lines().filter(({ type }) => type === "CLOSE");
    const dead = new Map<string, number>();
    for (const batch of report.batches) for (const [d, b] of Object.entries(batch.directions)) if (b.registered && !b.leads) dead.set(d, (dead.get(d) ?? 0) + 1);
    // Every direction tried in two batches with no lead and two trials is closed, and only those.
    expect(closes.length).toBeGreaterThan(0);
    for (const close of closes) expect(dead.get(String(close.data.direction))).toBeGreaterThanOrEqual(2);
    expect(report.invariants).toEqual([]);
  }, 600_000);

  test("applies the user's raised limits", async () => {
    const { deps, ledger, lines } = setup({ trials: 0, executions: 0, runtime: 0 });
    const blocked = await runLoop(campaign, deps, { ...options, maxBatches: 1 });
    expect(blocked.stoppedBecause).toContain("no trial");
    const limits = { campaign: campaign.id, raises: [{ trials: 2, executions: 2, runtimeMinutes: 10, dataRequests: 0, approvedBy: "USER" as const, approvedOn: "2026-12-13", reason: "test" }] };
    const report = await runLoop(campaign, deps, { ...options, limits });
    expect(ledger.state.limits).toEqual({ trials: 2, executions: 2, runtime: 10 });
    expect(report.batches[0].hypotheses).toHaveLength(2);
    expect(lines().filter(({ type }) => type === "LIMITS")).toHaveLength(1);
  }, 300_000);
});
