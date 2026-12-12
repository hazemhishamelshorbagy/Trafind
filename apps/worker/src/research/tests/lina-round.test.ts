/**
 * What: Tests a confirmation round end to end offline: draft a round from journal leads, refuse
 * it uncommitted or before its slice ends, run it once on a synthetic slice, refuse the second
 * run, and consume the slice.
 * Why: Phase C5b: the runner refuses without a commit and a round never runs twice.
 */
import { describe, expect, test } from "vitest";
import {
  behaviourSpecId,
  buildEvidence,
  canonicalBehaviourSpec,
  EXPOSURE_SOURCES,
  findHoldout,
  findMeasurementBlock,
  HoldoutRegistry,
  Journal,
  LinaRecorder,
  MemoryJournalStorage,
  MemoryLedger,
  MemoryResultStore,
  validateRoundFile,
  type BehaviourSpec,
  type CampaignFile,
  type Candle,
  type SpecSeries,
} from "@trafind/trading-core";
import { campaignLeads, draftRound, runRound, type RoundDeps } from "../lina-round.js";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const HOUR = 3_600_000;
const campaign = {
  id: "c-futures-1", market: "FUTURES", rulesVersion: "lina-rules-v3", alpha: 0.05, rounds: 4, screenLevel: 0.2, batchLevel: 0.0125, batches: 8, maxBatchSize: 12,
  limits: { trials: 12, executions: 12, runtimeMinutes: 60, dataRequests: 0 }, approvedOn: "2026-12-13",
} as CampaignFile;
const spec = (n: number): BehaviourSpec => ({
  version: 1, market: "USD_M_FUTURES", candles: "1h", scope: { universe: "study-8-top-20" }, side: "long", horizon: 6,
  factors: [[{ when: { cmp: "<", left: { in: "return", n }, right: { const: -0.01 } } }]], measurement: findMeasurementBlock("m-futures-net-v2")!,
});

let seed = 4242;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

function sliceSeries(): SpecSeries[] {
  const start = Date.parse("2027-05-01T00:00:00Z");
  const end = Date.parse("2027-12-16T00:00:00Z");
  return Array.from({ length: 4 }, (_, c) => {
    const candles: Candle[] = [];
    let price = 50 + c;
    for (let time = start; time < end; time += HOUR) {
      const open = price;
      price = Math.max(1, price * (1 + (random() - 0.5) * 0.02));
      candles.push({ openTime: new Date(time), closeTime: new Date(time + HOUR - 1), open, high: Math.max(open, price) * 1.002, low: Math.min(open, price) * 0.998, close: price, volume: 1000 });
    }
    return { symbol: `C${c}USDT`, candles, funding: [] };
  });
}

async function setup() {
  const storage = new MemoryJournalStorage();
  const journal = new Journal(storage);
  const ledger = new MemoryLedger(campaign.id, { trials: 12, executions: 12, runtime: 60 });
  const results = new MemoryResultStore();
  const recorder = new LinaRecorder({ journal, ledger, results }, "test");
  await recorder.start(0);
  const ids: string[] = [];
  for (const n of [5, 10]) {
    const id = behaviourSpecId(spec(n));
    ids.push(id);
    await recorder.register(id, { batch: "c-futures-1-b1", name: `drop ${n}`, proposer: "test", spec: JSON.parse(canonicalBehaviourSpec(spec(n))), kind: "root", informationDate: "2026-12-10" });
    const days = Array.from({ length: 200 }, (_, i) => {
      const z = 0.003 + (random() - 0.5) * 0.02;
      return { day: new Date(Date.parse("2022-01-01T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10), x: z, y: 0, z, d: z, events: 1 };
    });
    await recorder.run(id, () => ({ content: JSON.stringify({ id, days, events: 200, liquidated: 0, blockMeans: [], unitsMeasured: 1 }), minutes: 0.1 }), 1);
  }
  await recorder.note("batch:c-futures-1-b1", "BATCH", { batch: "c-futures-1-b1", hypotheses: ids.map((id) => ({ id, state: "LEAD" })), directions: {}, proposals: [] });
  const evidence = buildEvidence({
    holdout: findHoldout("H3"), generatedAt: "2027-12-20T00:00:00.000Z", through: "2027-12-19",
    sources: EXPOSURE_SOURCES.map((source) => ({ source, query: source, rows: 0 })), records: [], unloggedBefore: "2026-12-13", limits: ["test"],
  });
  const registry = new HoldoutRegistry(evidence, { holdout: "H3", evidenceHash: evidence.hash, by: "USER", commit: COMMIT, approvedOn: "2027-12-20" }, [], []);
  const leads = campaignLeads(journal.lines(), results);
  const file = draftRound({ campaign, round: 1, holdout: "H3", slice: 0, members: ids.map((id, i) => ({ id, name: `drop ${i}` })), leads, approvedOn: "2026-12-13" });
  const deps: RoundDeps = {
    campaign, file, commit: { hash: COMMIT, date: "2026-12-13" }, committedRounds: [file], campaigns: new Map([[campaign.id, campaign]]),
    registry: { registry }, journal, ledger, results, holder: "test", now: () => 1000, today: "2027-12-20", loadSlice: sliceSeries,
  };
  return { deps, leads, file, storage };
}

describe("a confirmation round", () => {
  test("is drafted from leads, refused uncommitted or early, runs once", async () => {
    const { deps, leads, file } = await setup();
    expect(validateRoundFile(file, campaign, leads)).toEqual([]);
    expect(await runRound({ ...deps, commit: undefined })).toMatchObject({ refused: [expect.stringContaining("committed")] });
    const early = await runRound({ ...deps, today: "2027-12-14" });
    expect("refused" in early && early.refused.join()).toContain("after its slice");
    const first = await runRound(deps);
    if (!("result" in first)) throw new Error(first.refused.join("; "));
    expect(first.result.label).toBe("PROSPECTIVE");
    expect(first.result.window.firstDay).toBe("2027-07-05");
    expect(first.result.decisions).toHaveLength(2);
    expect(first.result.decisions.every(({ eventDays }) => eventDays > 40)).toBe(true);
    // A random walk has no edge: nothing is confirmed, and nothing is handed off.
    expect(first.result.handOffs).toEqual([]);
    expect(first.result.consumed).toMatchObject({ holdout: "H3", index: 0 });
    const again = await runRound(deps);
    expect("refused" in again && again.refused.join()).toContain("runs once");
  }, 120_000);
});
