/**
 * What: Tests the holdout exposure audit (stored rows to exposed units, the evidence file) and
 * the loading of a registry from committed evidence and the user's approval.
 * Why: C3b: planted exposures in every source must be marked, unlogged days flagged, and no
 * unit may be ELIGIBLE without a committed approval of the exact evidence.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { ExposureSourceRows } from "@trafind/database";
import { HoldoutRegistry } from "@trafind/trading-core";
import { apiReadExposures, evidenceMarkdown, exposureEvidence, messageExposures, READ_LOOKBACK_DAYS } from "../lina-exposure.js";
import { loadHoldoutRegistry, reservedPeriods, type GitView } from "../lina-holdout-registry.js";

const d = (iso: string) => new Date(iso);
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function rows(change: Partial<ExposureSourceRows> = {}): ExposureSourceRows {
  return {
    backtests: [{ id: "b1", symbol: "BTCUSDT", marketType: "SPOT", strategyName: "S", startTime: d("2027-01-01T00:00:00Z"), endTimeExclusive: d("2027-01-04T00:00:00Z") }],
    paperAccounts: [{ id: "p1", name: "Spot SOL", symbol: "SOLUSDT", marketType: "SPOT", createdAt: d("2026-12-20T10:00:00Z"), lastProcessedOpenTime: d("2027-01-10T05:00:00Z"), updatedAt: d("2027-01-10T06:00:00Z") }],
    miraSnapshots: [{ id: "m1", symbol: "ETHUSDT", markets: ["SPOT", "USD_M_FUTURES"], dataStart: d("2027-01-05T00:00:00Z"), dataEnd: d("2027-01-06T23:00:00Z") }],
    sentMessages: [{ id: "s1", key: "daily-2027-01-20", sentAt: d("2027-01-20T09:00:00Z"), symbols: ["XRPUSDT"] }],
    apiReads: [
      { id: 1n, path: "/candles", requestedAt: d("2027-01-25T12:00:00Z"), query: { symbol: "BNBUSDT", marketType: "SPOT", startTime: "2027-01-22T00:00:00Z", endTime: "2027-01-23T00:00:00Z" }, symbol: "BNBUSDT" },
      { id: 2n, path: "/research", requestedAt: d("2027-02-28T12:00:00Z"), query: {}, symbol: null },
    ],
    exposureLoggingSince: d("2026-12-12T15:00:00Z"),
    queries: { backtest_runs: "q", paper_trading: "q", mira_snapshots: "q", sent_messages: "q", api_read_log: "q" },
    ...change,
  };
}

describe("exposure audit", () => {
  const evidence = exposureEvidence("H2", rows(), [
    { study: "13", market: "SPOT", start: "2027-02-01", end: "2027-02-03", use: "DEVELOPMENT", source: "ledger" },
    { study: "14", market: "USD_M_FUTURES", start: "2027-02-01", end: "2027-02-03", use: "DEVELOPMENT", source: "ledger" },
  ], "2027-03-31", "2027-04-01T00:00:00.000Z");
  const approval = { holdout: "H2" as const, evidenceHash: evidence.hash, by: "USER", commit: COMMIT, approvedOn: "2027-04-01" };
  const registry = new HoldoutRegistry(evidence, approval);
  const state = (symbol: string, day: string) => registry.status(symbol, day).state;

  test("marks a planted exposure from every source, on Spot only", () => {
    expect(state("BTCUSDT", "2027-01-03")).toBe("EXPOSED");
    expect(state("BTCUSDT", "2027-01-04")).toBe("ELIGIBLE");
    expect(state("SOLUSDT", "2027-01-10")).toBe("EXPOSED");
    expect(state("SOLUSDT", "2027-01-11")).toBe("ELIGIBLE");
    expect(state("ETHUSDT", "2027-01-06")).toBe("EXPOSED");
    expect(state("XRPUSDT", "2027-01-13")).toBe("EXPOSED");
    expect(state("XRPUSDT", "2027-01-12")).toBe("ELIGIBLE");
    expect(state("BNBUSDT", "2027-01-22")).toBe("EXPOSED");
    expect(state("BNBUSDT", "2027-01-24")).toBe("ELIGIBLE");
    expect(state("ADAUSDT", "2027-02-02")).toBe("EXPOSED");
    expect(evidence.exposures.find((e) => e.source === "research")).toMatchObject({ start: "2027-02-01", end: "2027-02-02" });
    expect(state("ADAUSDT", "2027-02-27")).toBe("EXPOSED");
    expect(evidence.exposures.every((e) => e.market === "SPOT")).toBe(true);
    expect(evidence.sources).toHaveLength(6);
  });

  test("flags days before logging began as UNLOGGED", () => {
    expect(evidence.unloggedBefore).toBe("2026-12-13");
    expect(registry.status("ADAUSDT", "2026-12-12").unlogged).toBe(true);
    expect(registry.status("ADAUSDT", "2026-12-13").unlogged).toBe(false);
    const never = exposureEvidence("H2", rows({ exposureLoggingSince: null }), [], "2027-03-31", "2027-04-01T00:00:00.000Z");
    expect(never.unloggedBefore).toBe("2027-04-01");
  });

  test("an office read without a range covers the days before it, both markets without a market", () => {
    const [spot, futures] = apiReadExposures([rows().apiReads[1]!]);
    expect(spot).toMatchObject({ market: "SPOT", symbol: "*", end: "2027-02-28" });
    expect(futures!.market).toBe("FUTURES");
    expect(Date.parse(spot!.end) - Date.parse(spot!.start)).toBe(READ_LOOKBACK_DAYS * 86_400_000);
    expect(messageExposures(rows().sentMessages)).toHaveLength(2);
  });

  test("the markdown names the hash and how the user approves", () => {
    const md = evidenceMarkdown(evidence);
    expect(md).toContain(evidence.hash);
    expect(md).toContain("H2-approval.json");
    expect(md).toContain("cannot see");
  });
});

describe("loading the registry", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function setUp(git: Partial<GitView> = {}, approve = true) {
    dir = mkdtempSync(join(tmpdir(), "lina-holdouts-"));
    const evidence = exposureEvidence("H2", rows(), [], "2027-03-31", "2027-04-01T00:00:00.000Z");
    writeFileSync(join(dir, "H2-evidence-2027-03-31.json"), JSON.stringify(evidence));
    if (approve) writeFileSync(join(dir, "H2-approval.json"), JSON.stringify({ holdout: "H2", evidenceHash: evidence.hash, by: "USER", commit: COMMIT, approvedOn: "2027-04-02" }));
    const view: GitView = { addedIn: () => [COMMIT], committedClean: () => true, ...git };
    return loadHoldoutRegistry("H2", [], { dir, git: view });
  }

  test("loads with committed, approved evidence", () => {
    const result = setUp();
    expect("registry" in result && result.registry.status("ADAUSDT", "2027-03-15").state).toBe("ELIGIBLE");
  });

  test("refuses without an approval, uncommitted files, or an approval of another commit", () => {
    expect(setUp({}, false)).toEqual({ problems: [expect.stringContaining("no approval")] });
    expect((setUp({ committedClean: (file) => !file.endsWith("approval.json") }) as { problems: string[] }).problems.join()).toContain("approval file is not committed");
    expect((setUp({ addedIn: () => ["f".repeat(40)] }) as { problems: string[] }).problems.join()).toContain("did not add the evidence file");
  });

  test("forward tests reserve their days", () => {
    expect(reservedPeriods().every((period) => period.reason.startsWith("forward test"))).toBe(true);
  });
});
