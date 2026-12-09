/**
 * What: Tests what the employees say, the test periods, and the new proxy routes.
 * Why: The office must never claim more than the stored facts show.
 */
import { describe, expect, test } from "vitest";
import { niceTicks } from "../src/components/charts/time-chart";
import { availablePeriods, BACKTEST_INTERVALS, backtestRange } from "../src/lib/backtest-range";
import { formatMoneyChange, formatPercent } from "../src/lib/format";
import { handleDashboardBffRequest } from "../src/lib/server/dashboard-bff-core";
import { briefTeam, EXPECTED_SERIES, type OfficeFacts } from "../src/lib/team";
import { thinCurve } from "../src/lib/thin-curve";
import type { DataStatus, PaperAccount } from "../src/lib/types";

function dataStatus(change: Partial<DataStatus["series"][number]> = {}): DataStatus {
  const series = EXPECTED_SERIES.map((expected) => ({
    ...expected,
    symbol: "SOLUSDT",
    candles: 100,
    firstOpenTime: "2026-01-01T00:00:00.000Z",
    lastOpenTime: "2026-01-05T00:00:00.000Z",
    missingCandles: 0,
    upToDate: true,
  }));
  Object.assign(series[0], change);
  return { checkedAt: "2026-01-05T00:00:00.000Z", symbols: ["SOLUSDT"], series, futuresSeries: [] };
}

function account(risk: Partial<PaperAccount["risk"]> = {}): PaperAccount {
  return {
    name: "Test",
    status: "active",
    initialCapital: 1000,
    equity: 950,
    position: { hasOpenPosition: false },
    risk: {
      dailyLossPercent: 0,
      dailyLossLimitPercent: 3,
      currentDrawdownPercent: 0,
      maxDrawdownLimitPercent: 10,
      maxDrawdownLocked: false,
      ...risk,
    },
  } as PaperAccount;
}

const facts: OfficeFacts = {
  apiOnline: true,
  data: dataStatus(),
  accounts: [account()],
  backtests: [],
  market: { symbol: "SOLUSDT", changePercent: -2 },
};

describe("briefTeam", () => {
  test("reports good news only when every chart is there", () => {
    expect(briefTeam(facts).data).toMatchObject({ mood: "good", headline: "Data complete" });
    expect(briefTeam({ ...facts, data: dataStatus({ missingCandles: 4 }) }).data.mood).toBe("busy");
    expect(
      briefTeam({ ...facts, data: { ...dataStatus(), symbols: ["SOLUSDT", "BTCUSDT"] } }).data.mood,
    ).toBe("busy");
  });

  test("a late minute candle means the data is behind and the worker stopped", () => {
    const team = briefTeam({ ...facts, data: dataStatus({ upToDate: false }) });
    expect(team.data.headline).toBe("Data is behind");
    expect(team.systems.headline).toBe("Worker stopped");

    const catchingUp = dataStatus();
    catchingUp.series[1].upToDate = false;
    expect(briefTeam({ ...facts, data: catchingUp }).data.headline).toBe("Catching up");
  });

  test("a failed request is never shown as an empty or healthy answer", () => {
    const team = briefTeam({
      apiOnline: false,
      data: null,
      accounts: null,
      backtests: null,
      market: null,
    });
    expect(team.systems.mood).toBe("alert");
    for (const id of ["data", "markets", "research", "trading", "risk", "finance"] as const) {
      expect(team[id].mood).toBe("away");
    }
  });

  test("the risk officer warns near a limit and raises the alarm on a lock", () => {
    expect(briefTeam(facts).risk.mood).toBe("good");
    expect(briefTeam({ ...facts, accounts: [account({ dailyLossPercent: 2.4 })] }).risk.mood).toBe("warning");
    expect(briefTeam({ ...facts, accounts: [account({ maxDrawdownLocked: true })] }).risk.mood).toBe("alert");
  });

  test("the accountant reports losses as losses", () => {
    expect(briefTeam(facts).finance.headline).toBe("−5.0% overall");
  });
});

test("signs never appear on a rounded zero", () => {
  expect(formatPercent(-0.001)).toBe("0.0%");
  expect(formatMoneyChange(-0.001)).toBe("0.00 USDT");
  expect(formatMoneyChange(-12.5)).toBe("−12.50 USDT");
});

test("every candle length offers periods inside the API limits", () => {
  for (const interval of BACKTEST_INTERVALS) {
    expect(availablePeriods(interval).length).toBeGreaterThan(0);
  }
  expect(availablePeriods("15m").map(({ days }) => days)).toEqual([30, 90, 180]);
  expect(availablePeriods("1d").map(({ days }) => days)).toEqual([365, 730, 1095]);
  expect(backtestRange(30, Date.parse("2026-03-31T15:20:00Z"))).toEqual({
    startTime: "2026-03-01T00:00:00.000Z",
    endTimeExclusive: "2026-03-31T00:00:00.000Z",
  });
});

test("a thinned curve keeps its ends, its peak, and its worst point", () => {
  const curve = Array.from({ length: 20_000 }, (_, index) => ({ equity: 1000 + (index % 7) }));
  curve[12_345] = { equity: 1 };
  curve[777] = { equity: 5000 };
  const thin = thinCurve(curve);
  expect(thin.length).toBeLessThanOrEqual(600);
  expect(thin[0]).toBe(curve[0]);
  expect(thin.at(-1)).toBe(curve.at(-1));
  expect(thin).toContain(curve[12_345]);
  expect(thin).toContain(curve[777]);

  // A flat half must still fill half of the chart.
  const halfFlat = curve.map((point, index) => ({ index, equity: index < 10_000 ? 1000 : point.equity }));
  const flatShare = thinCurve(halfFlat).filter(({ index }) => index < 10_000).length / thinCurve(halfFlat).length;
  expect(flatShare).toBeCloseTo(0.5, 1);
});

test("axis ticks are round and stay inside the range", () => {
  expect(niceTicks(940, 1060)).toEqual([950, 1000, 1050]);
  expect(niceTicks(5, 5)).toEqual([5]);
});

describe("dashboard proxy", () => {
  async function send(path: string, method = "GET", body?: unknown) {
    const calls: { url: string; body: unknown }[] = [];
    const response = await handleDashboardBffRequest(
      new Request(`http://localhost:3000/api/dashboard/${path}`, {
        method,
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      path.split("?")[0].split("/"),
      { apiBaseUrl: "http://localhost:4000", dashboardOrigin: "http://localhost:3000" },
      () => true,
      async (url, init) => {
        calls.push({ url: String(url), body: init?.body });
        return Response.json({ success: true, data: {} });
      },
    );
    return { status: response.status, calls };
  }

  test("forwards the office's new requests", async () => {
    const backtest = { symbol: "BTCUSDT", interval: "1h", initialCapital: 1000 };
    expect((await send("backtests", "POST", backtest)).calls).toEqual([
      { url: "http://localhost:4000/api/backtests", body: JSON.stringify(backtest) },
    ]);
    const requests = [
      await send("paper-trading/accounts", "POST", { name: "A", symbol: "BTCUSDT", marketType: "spot" }),
      await send("market/data-status"),
      await send("backtests?limit=20"),
      await send("backtests/a3785a19-8efc-4c7f-99a6-6489a5c1a745"),
    ];
    expect(requests.map(({ calls }) => calls[0]?.url.replace("http://localhost:4000", ""))).toEqual([
      "/api/paper-trading/accounts",
      "/api/market/data-status",
      "/api/backtests?limit=20",
      "/api/backtests/a3785a19-8efc-4c7f-99a6-6489a5c1a745",
    ]);
  });

  test("rejects unknown fields, nested values, and bad ids before the API", async () => {
    for (const attempt of [
      await send("paper-trading/accounts", "POST", { name: "A", status: "active" }),
      await send("backtests", "POST", { symbol: { not: "a string" } }),
      await send("backtests", "POST", []),
      await send("backtests?limit=1000"),
      await send("backtests/not-an-id"),
      await send("market/data-status?symbol=X"),
    ]) {
      expect(attempt).toEqual({ status: 400, calls: [] });
    }
  });
});
