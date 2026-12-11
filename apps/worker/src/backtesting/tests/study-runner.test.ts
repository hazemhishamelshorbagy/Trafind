/**
 * What: Tests the research pipeline end to end on made-up data: the data ledger, the lock,
 * behaviour and strategy studies, and the audit of saved results.
 * Why: The runner enforces the study rules, so each refusal must happen before anything runs.
 */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { DEFAULT_PASS_RULES, type Behaviour, type Candle, type Strategy, type StudySpec } from "@trafind/trading-core";
import { seenMonths } from "../../research/data-ledger.js";
import { auditResults, readDecisions } from "../../research/research-records.js";
import { prepareLock, type GitAccess } from "../study-lock.js";
import { checkCandles, dailyReturns, FUTURES_COSTS, runGroups, runStudy, SPOT_COSTS, type BehaviourStudy, type StrategyStudy } from "../study-runner.js";
import type { Market } from "../study-tools.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "study-runner-"));
  mkdirSync(join(root, "specs"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const git = (over: Partial<GitAccess> = {}): GitAccess => ({ dirty: () => [], lastCommit: () => "abc", head: () => "def", ...over });
const options = (over = {}) => ({
  period: "development" as const, git: git(), resultsRoot: join(root, "results"), cacheRoot: join(root, "cache"),
  registerFile: "candidates.ts", repoRoot: root, ledger: [], ...over,
});
const writeSpec = (text = "spec v1") => writeFileSync(join(root, "specs/12.ts"), text);

// Registered candidate names of study 10 are reused so the register needs no test entries.
const spec = (over: Partial<StudySpec> = {}): StudySpec => ({
  id: "10", title: "t", family: "MOMENTUM", kind: "CONFIRMATORY", hypothesis: "h", mechanism: "m", disproof: "d", parent: "M2",
  market: "USD_M_FUTURES", universe: "u", data: ["1h"], periods: { development: { start: "2027-01-01", end: "2027-03-01" } },
  candidates: ["Reversal daily"], neighbours: ["Reversal daily wider"], sampleMin: 20,
  rules: { ...DEFAULT_PASS_RULES, minDeflatedSharpe: null }, ...over,
});

const candles = (count: number, step: number, drift: number, start = Date.UTC(2027, 0, 1)): Candle[] =>
  Array.from({ length: count }, (_, i) => {
    const open = 100 * (1 + drift) ** i * (1 + 0.003 * Math.sin(i));
    const close = 100 * (1 + drift) ** (i + 1) * (1 + 0.003 * Math.sin(i + 1));
    return { openTime: new Date(start + i * step), closeTime: new Date(start + (i + 1) * step - 1), open, close, high: Math.max(open, close) * 1.002, low: Math.min(open, close) * 0.998, volume: 10 };
  });

const follow = (name: string): Behaviour => ({ name, lookback: 2, horizon: 1, detect: (h) => (h[1].close > h[0].close ? 1 : -1) });
const behaviourStudy = (drift: number, over: Partial<StudySpec> = {}): BehaviourStudy => ({
  type: "behaviour", spec: spec(over), specFile: "specs/12.ts",
  load: async () => [{ symbol: "X", candles: candles(70, DAY, drift) }, { symbol: "Y", candles: candles(70, DAY, drift) }],
  behaviours: [follow("Reversal daily"), follow("Reversal daily wider")],
  costs: { normal: 0.002, double: 0.004 },
});

describe("data ledger", () => {
  test("knows which months other studies used", () => {
    expect(seenMonths("USD_M_FUTURES", { start: "2025-01-01", end: "2025-03-01" })).toEqual(["2025-01", "2025-02"]);
    expect(seenMonths("USD_M_FUTURES", { start: "2027-07-01", end: "2027-09-01" })).toEqual([]);
    expect(seenMonths("USD_M_FUTURES", { start: "2026-12-14", end: "2027-01-01" }, "FT1")).toEqual(["2026-12"]);
  });
});

describe("lock", () => {
  const lock = (over = {}) => prepareLock({ study: "12", specFile: "specs/12.ts", registerFile: "candidates.ts", resultsDirectory: join(root, "results/12"), period: "development", git: git(), repoRoot: root, ...over });
  test("refuses uncommitted or never committed rules", () => {
    writeSpec();
    expect(() => lock({ git: git({ dirty: () => ["specs/12.ts"] }) })).toThrow("Commit the rules");
    expect(() => lock({ git: git({ lastCommit: () => "" }) })).toThrow("never been committed");
  });
  test("refuses a changed spec, a second hidden run, and a hidden run first", async () => {
    writeSpec();
    expect(() => lock({ period: "hidden" })).toThrow("development period first");
    await runStudy(behaviourStudy(0.01, { periods: { development: { start: "2027-01-01", end: "2027-03-01" }, hidden: { start: "2027-03-01", end: "2027-04-01" } } }), options());
    await runStudy(behaviourStudy(0.01, { periods: { development: { start: "2027-01-01", end: "2027-03-01" }, hidden: { start: "2027-03-01", end: "2027-04-01" } } }), options({ period: "hidden" }));
    expect(() => lock({ study: "10", resultsDirectory: join(root, "results/10"), period: "hidden" })).toThrow("already been run once");
    writeSpec("spec v2");
    expect(() => lock({ study: "10", resultsDirectory: join(root, "results/10") })).toThrow("spec changed");
  });
});

describe("behaviour studies", () => {
  test("a steady trend followed after costs is accepted; the reverse is rejected", async () => {
    writeSpec();
    const up = await runStudy(behaviourStudy(0.01), options());
    expect(up.decision).toBe("ACCEPT");
    expect(up.candidates["Reversal daily"].evidence.sample).toBeGreaterThanOrEqual(20);
    rmSync(join(root, "results"), { recursive: true });
    const flat = await runStudy(behaviourStudy(0), options());
    expect(flat.decision).toBe("REJECT");
  });
  test("exploratory work is capped, unregistered candidates and seen data are refused", async () => {
    writeSpec();
    expect((await runStudy(behaviourStudy(0.01, { kind: "EXPLORATORY", parent: undefined }), options())).decision).toBe("INCONCLUSIVE");
    const unknown = { ...behaviourStudy(0.01, { candidates: ["Unknown"], neighbours: [] }), behaviours: [follow("Unknown")] };
    await expect(runStudy(unknown, options())).rejects.toThrow("Register these candidates");
    await expect(runStudy({ ...behaviourStudy(0.01), behaviours: [follow("Reversal daily")] }, options())).rejects.toThrow("exactly its candidates");
    await expect(runStudy(behaviourStudy(0.01, { periods: { development: { start: "2025-01-01", end: "2025-03-01" } } }), options({ ledger: undefined }))).rejects.toThrow("needs unseen data");
  });
  test("bad data makes a study inconclusive", async () => {
    writeSpec();
    const study = behaviourStudy(0.01);
    const broken = { ...study, load: async () => [{ symbol: "X", candles: candles(70, DAY, 0.01).filter((_, i) => i !== 10) }] };
    const outcome = await runStudy(broken, options());
    expect(outcome.decision).toBe("INCONCLUSIVE");
    expect(outcome.dataIssues[0]).toContain("gap");
  });
});

describe("strategy studies", () => {
  test("run every candidate and neighbour through the engine, save, decide, and pass the audit", async () => {
    writeSpec();
    const hold = (name: string): Strategy => ({
      name, minimumCandles: 1,
      analyze: (_c, position) => (position === "LONG" ? { action: "HOLD", reason: "hold" } : { action: "BUY", reason: "buy", stopLoss: 1 }),
    });
    const market = (symbol: string): Market => {
      const hourly = candles(24 * 59, HOUR, 0.0004);
      return { symbol, candles: hourly, warmupCandles: 0, hourly, fundingRates: new Map(hourly.map(({ openTime }) => [openTime.getTime(), 0])), rules: null };
    };
    const study: StrategyStudy = {
      type: "strategy", spec: spec({ sampleMin: 1, rules: { ...DEFAULT_PASS_RULES, minDeflatedSharpe: null, profitWithoutBestFive: false } }),
      specFile: "specs/12.ts", load: async () => [market("X"), market("Y")],
      strategies: { "Reversal daily": () => hold("a"), "Reversal daily wider": () => hold("b") },
    };
    const outcome = await runStudy(study, options());
    expect(outcome.candidates["Reversal daily"].evidence.netDouble).toBeGreaterThan(0);
    expect(outcome.candidates["Reversal daily"].evidence.signalNetDouble).toBeGreaterThan(0);
    expect(outcome.decision).toBe("ACCEPT");
    expect(readDecisions(join(root, "results")).map(({ candidate, decision }) => [candidate, decision])).toEqual([["Reversal daily", "ACCEPT"]]);
    expect(auditResults(join(root, "results"), join(root, "cache"), root, () => true)).toEqual([]);
    writeSpec("spec v2");
    expect(auditResults(join(root, "results"), join(root, "cache"), root, () => true)).toEqual(["10: spec changed after its first run"]);
  });
});

describe("generated batches in the runner", () => {
  const hourlyMarket = (symbol: string): Market => {
    const hourly = candles(24 * 59, HOUR, 0.0004);
    return { symbol, candles: hourly, warmupCandles: 0, hourly, fundingRates: new Map(hourly.map(({ openTime }) => [openTime.getTime(), 0])), rules: null };
  };
  const enter = (action: "BUY" | "SELL"): Strategy => ({
    name: action, minimumCandles: 1,
    analyze: (history, position = "FLAT") => {
      const close = history[history.length - 1].close;
      return position === "FLAT" ? { action, reason: "enter", stopLoss: action === "BUY" ? close * 0.5 : close * 1.5 } : { action: "HOLD", reason: "hold" };
    },
  });
  // Two registered names of study 10, judged as each other's neighbours, as grid points are.
  const batch = (over: Partial<StrategyStudy> = {}): StrategyStudy => ({
    type: "strategy",
    spec: spec({ candidates: ["Reversal daily", "Reversal weekly"], neighbours: [], sampleMin: 1, rules: { ...DEFAULT_PASS_RULES, minDeflatedSharpe: null, profitWithoutBestFive: false } }),
    specFile: "specs/12.ts", load: async () => [hourlyMarket("X")],
    strategies: { "Reversal daily": () => enter("BUY"), "Reversal weekly": () => enter("SELL") },
    neighboursOf: (name) => [name === "Reversal daily" ? "Reversal weekly" : "Reversal daily"],
    ...over,
  });

  test("judge each candidate against its own neighbours", async () => {
    writeSpec();
    const outcome = await runStudy(batch(), options());
    const daily = outcome.candidates["Reversal daily"];
    expect(daily.evidence.netDouble).toBeGreaterThan(0);
    expect(daily.evidence.neighbours).toEqual([outcome.candidates["Reversal weekly"].evidence.netDouble]);
    expect(daily.decision).toBe("INCONCLUSIVE");
    expect(daily.reasons).toContain("a neighbour is not profitable");
    expect(outcome.candidates["Reversal weekly"].decision).toBe("REJECT");
  });

  test("refuse a candidate without a neighbour before anything runs", async () => {
    writeSpec();
    await expect(runStudy(batch({ neighboursOf: () => [] }), options())).rejects.toThrow("needs at least one neighbour");
    await expect(runStudy(batch({ neighboursOf: (name) => [name] }), options())).rejects.toThrow("needs at least one neighbour");
  });

  test("keep a failed run: its attempt in the lock and its error in a file", async () => {
    writeSpec();
    const broken: Strategy = { name: "broken", minimumCandles: 1, analyze: () => { throw new Error("feature exploded"); } };
    await expect(runStudy(batch({ strategies: { "Reversal daily": () => broken, "Reversal weekly": () => enter("SELL") } }), options())).rejects.toThrow("feature exploded");
    const directory = join(root, "results/10");
    expect(JSON.parse(readFileSync(join(directory, "failure-development.json"), "utf8")).error).toBe("feature exploded");
    expect(JSON.parse(readFileSync(join(directory, "lock.json"), "utf8")).runs).toHaveLength(1);
    expect(auditResults(join(root, "results"), join(root, "cache"), root, () => true)).toEqual([]);
  });
});

describe("helpers", () => {
  test("daily returns use each UTC day's last value", () => {
    const times = [0, HOUR, DAY, DAY + HOUR, 2 * DAY].map((t) => new Date(t));
    expect(dailyReturns(times, [100, 101, 102, 110, 99])).toEqual([110 / 101 - 1, 99 / 110 - 1]);
  });
  test("candle checks find impossible prices", () => {
    const bad = candles(3, DAY, 0);
    bad[1] = { ...bad[1], high: bad[1].low / 2 };
    expect(checkCandles("X", bad)[0]).toContain("impossible prices");
  });
});

describe("runGroups", () => {
  const always: Strategy = {
    name: "always long", minimumCandles: 1, lookbackCandles: 1,
    analyze: (history, position = "FLAT") =>
      position === "FLAT" ? { action: "BUY", reason: "test", stopLoss: history[history.length - 1].close * 0.5 } : { action: "HOLD", reason: "test" },
  };
  const market = (symbol: string, count: number, start: number): Market => {
    const hourly = candles(count, HOUR, 0.001, start);
    return { symbol, candles: hourly, warmupCandles: 0, hourly, fundingRates: new Map(hourly.map(({ openTime }) => [openTime.getTime(), 0])), rules: null };
  };

  test("adds a group's accounts by time and keeps a stopped coin's last equity", () => {
    const start = Date.UTC(2027, 0, 1);
    const config = { ...FUTURES_COSTS.none };
    const both = runGroups([[market("A", 72, start), market("B", 30, start)]], () => always, config);
    const alone = runGroups([[market("A", 72, start)]], () => always, config);
    const short = runGroups([[market("B", 30, start)]], () => always, config);
    expect(both.profit).toBeCloseTo(alone.profit + short.profit, 6);
    expect(both.trades.map(({ symbol }) => symbol).sort()).toEqual(["A", "B"]);
  });

  test("runs each group fresh and joins their daily returns", () => {
    const start = Date.UTC(2027, 0, 1);
    const config = { ...FUTURES_COSTS.none };
    const first = runGroups([[market("A", 72, start)]], () => always, config);
    const second = runGroups([[market("A", 72, start + 3 * DAY)]], () => always, config);
    const joined = runGroups([[market("A", 72, start)], [market("A", 72, start + 3 * DAY)]], () => always, config);
    expect(joined.dailyReturns).toEqual([...first.dailyReturns, ...second.dailyReturns]);
    expect(joined.profit).toBeCloseTo(first.profit + second.profit, 6);
  });
});

describe("Spot studies", () => {
  const start = Date.UTC(2027, 0, 1);
  const coin = (): Market => {
    const hourly = candles(72, HOUR, 0.001, start);
    return { symbol: "A", candles: hourly, warmupCandles: 0, hourly, fundingRates: new Map(hourly.map(({ openTime }) => [openTime.getTime(), 0.01])), rules: null };
  };
  const enter = (action: "BUY" | "SELL"): Strategy => ({
    name: action, minimumCandles: 1, lookbackCandles: 1,
    analyze: (history, position = "FLAT") => {
      const close = history[history.length - 1].close;
      return position === "FLAT" ? { action, reason: "test", stopLoss: action === "BUY" ? close * 0.5 : close * 1.5 } : { action: "HOLD", reason: "test" };
    },
  });

  test("pay the Spot fee, no funding, and never short", () => {
    const spot = runGroups([[coin()]], () => enter("BUY"), SPOT_COSTS.normal, "SPOT");
    const futures = runGroups([[coin()]], () => enter("BUY"), SPOT_COSTS.normal, "USD_M_FUTURES");
    // The same fills; only the Futures run pays the 1% funding the coin's map holds.
    expect(spot.profit).toBeGreaterThan(futures.profit);
    expect(runGroups([[coin()]], () => enter("SELL"), SPOT_COSTS.normal, "SPOT").trades).toEqual([]);
    expect(SPOT_COSTS.normal.feeRate).toBe(0.001);
    expect(SPOT_COSTS.double.feeRate).toBe(0.002);
  });
});
