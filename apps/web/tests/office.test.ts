/**
 * What: Tests what the employees say, the test periods, and the new proxy routes.
 * Why: The office must never claim more than the stored facts show.
 */
import { describe, expect, test } from "vitest";
import { niceTicks } from "../src/components/charts/time-chart";
import { availablePeriods, BACKTEST_INTERVALS, backtestRange } from "../src/lib/backtest-range";
import { formatMoneyChange, formatPercent } from "../src/lib/format";
import { handleDashboardBffRequest } from "../src/lib/server/dashboard-bff-core";
import { briefTeam, describeSkip, EXPECTED_SERIES, newsForCoin, type OfficeFacts } from "../src/lib/team";
import { thinCurve } from "../src/lib/thin-curve";
import type { CarryReport, CoinCarry, CoinReport, DataStatus, LinaStatus, MarketReport, News, PaperAccount, TrustLevel } from "../src/lib/types";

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
    marketType: "spot",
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

const NOW = Date.parse("2026-01-05T12:00:00.000Z");

function market(change: Partial<CoinReport> = {}): MarketReport {
  const report: CoinReport = {
    asOf: "2026-01-05T11:59:59.999Z",
    price: 100,
    changePercent: -2,
    direction: "falling",
    movement: "normal",
    openInterestChangePercent: 1,
    fundingPercent: 0.01,
    premiumPercent: 0,
    events: [],
    ...change,
  };
  return { checkedAt: "2026-01-05T12:00:00.000Z", coins: [{ symbol: "SOLUSDT", report }] };
}

const news: News = {
  lastArrivedAt: "2026-01-05T11:50:00.000Z",
  headlines: [
    { title: "Solana news", source: "example.com", symbols: ["SOLUSDT"], publishedAt: "2026-01-05T10:00:00.000Z" },
    { title: "Rates held", source: "Federal Reserve", symbols: [], publishedAt: "2026-01-05T09:00:00.000Z" },
    { title: "Old", source: "example.com", symbols: ["SOLUSDT"], publishedAt: "2026-01-03T09:00:00.000Z" },
  ].map((headline) => ({ ...headline, url: "https://example.com", copies: 1, trust: { level: "unconfirmed", reason: "", supporters: [] } })),
};

function coinCarry(symbol: string, afterCosts: number, change: Partial<CoinCarry> = {}): CoinCarry {
  return {
    symbol,
    lastFunding: { time: "2026-01-05T08:00:00.000Z", rate: 0.0001 },
    intervalHours: 8,
    periods: [
      { days: 7, events: 21, positiveShare: 1, funding: 0.0021, afterCosts: -0.0015, complete: true },
      { days: 30, events: 90, positiveShare: 0.9, funding: afterCosts * 2 + 0.005, afterCosts, complete: true },
    ],
    basis: { openTime: "2026-01-05T10:00:00.000Z", spot: 100, futures: 100.05, gap: 0.0005 },
    ...change,
  };
}

function carry(...coins: CoinCarry[]): CarryReport {
  return { checkedAt: "2026-01-05T12:00:00.000Z", coins };
}

const facts: OfficeFacts = {
  apiOnline: true,
  data: dataStatus(),
  accounts: [account()],
  backtests: [],
  market: market(),
  news,
  carry: carry(coinCarry("SOLUSDT", 0.004), coinCarry("BTCUSDT", 0.001)),
  lina: null,
  now: NOW,
};

function lina(change: Partial<LinaStatus> = {}): LinaStatus {
  return {
    rules: {
      version: "lina-rules-v1", campaignAlpha: 0.05, rounds: 4, lifetimeAlphaPerMarket: 0.1, screenLevel: 0.2,
      batches: 8, maxBatchSize: 12, embargoDays: 20, deflatedSharpeMin: 0.95, closeAfterHypotheses: 24,
      closeAfterBatchesWithoutLead: 2, holdouts: [],
    },
    campaigns: [],
    rounds: [],
    holdoutAudits: [],
    alpha: { SPOT: { campaigns: 0, rounds: 0 }, FUTURES: { campaigns: 0, rounds: 0 }, lifetimePerMarket: 0.1 },
    trials: { rows: [], unregistered: [], listed: 76, counted: 238, sensitivity: [238, 476, 2380] },
    h1: { start: "2018-01-01", end: "2020-09-14", clean: true },
    exposure: {
      miraSnapshots: { rows: 1, latest: null },
      sentMessages: { rows: 0, latest: null },
      apiReads: { rows: 0, latest: null },
    },
    ...change,
  };
}

describe("Lina", () => {
  test("waits for an approved campaign, and repeats her stored count and H1", () => {
    const brief = briefTeam({ ...facts, lina: lina() }).behaviour;
    expect(brief).toMatchObject({ mood: "good", headline: "No campaign yet" });
    expect(brief.detail).toContain("238 trials");
    expect(brief.detail).toContain("2018-01-01 to 2020-09-14");
  });

  const campaign = (overdrawn: boolean | null): LinaStatus["campaigns"][number] => ({
    id: "c-futures-1", market: "FUTURES", alpha: 0.05, rounds: 4, approvedOn: "2026-12-13",
    budget: {
      trials: { used: 66, limit: 96 }, executions: { used: 66, limit: 96 }, runtimeMinutes: { used: 2.8, limit: 480 },
      dataRequests: { used: 0, limit: 0 }, raises: ["2026-12-13"], overdrawn,
    },
    batches: { used: 7, of: 8, list: [] },
    directions: [],
    leads: [{ id: "h-1", name: "drop", direction: "Futures", eventDays: 900, meanExcess: 0.01, p: 0.0001 }],
  });

  test("calls leads candidates and names the round waiting for its days", () => {
    const round = { id: "c-futures-1-r1", campaign: "c-futures-1", round: 1, holdout: "H3", slice: 0, share: 0.0125, label: "PROSPECTIVE" as const, approvedOn: "2026-12-13", members: [], state: "WAITING_FOR_SLICE" as const };
    const brief = briefTeam({ ...facts, lina: lina({ campaigns: [campaign(false)], rounds: [round] }) }).behaviour;
    expect(brief).toMatchObject({ mood: "busy", headline: "A round waits for its days" });
    expect(brief.detail).toContain("1 passed the screen as leads, which are candidates, not evidence");
    expect(brief.detail).toContain("Round c-futures-1-r1 waits for H3 slice 0");
    expect(brief.detail).not.toMatch(/profit|proven|confirmed/i);
  });

  test("warns when a campaign is overdrawn", () => {
    expect(briefTeam({ ...facts, lina: lina({ campaigns: [campaign(true)] }) }).behaviour).toMatchObject({ mood: "warning", headline: "Over budget" });
  });

  test("asks for the migration while the exposure tables are missing", () => {
    expect(briefTeam({ ...facts, lina: lina({ exposure: null }) }).behaviour).toMatchObject({
      mood: "warning",
      headline: "Records not set up",
    });
  });
});

describe("briefTeam", () => {
  test("the arbitrage watcher names the best full month after costs and calls it the past", () => {
    const cara = briefTeam(facts).arbitrage;
    expect(cara).toMatchObject({ mood: "good", headline: "SOL +0.40% in 30 days" });
    expect(cara.detail).toContain("+1.30% of funding");
    expect(cara.detail).toContain("not a promise");
  });

  test("the arbitrage watcher says when costs win, history is short, or funding stopped", () => {
    const losing = briefTeam({ ...facts, carry: carry(coinCarry("SOLUSDT", -0.001)) }).arbitrage;
    expect(losing).toMatchObject({ mood: "good", headline: "Costs win" });
    const short = coinCarry("SOLUSDT", 0.01);
    short.periods[1] = { ...short.periods[1], complete: false };
    expect(briefTeam({ ...facts, carry: carry(short) }).arbitrage.headline).toBe("Collecting history");
    expect(briefTeam({ ...facts, now: NOW + 6 * 3_600_000 }).arbitrage.mood).toBe("warning");
    const none = coinCarry("SOLUSDT", 0, { lastFunding: null });
    expect(briefTeam({ ...facts, carry: carry(none) }).arbitrage.headline).toBe("No funding yet");
  });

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

  test("Theo reports Spot accounts and Felix reports Futures accounts", () => {
    const futures = { ...account(), name: "F", marketType: "usdm", position: { hasOpenPosition: true, direction: "short" } } as PaperAccount;
    const team = briefTeam({ ...facts, accounts: [account(), futures] });
    expect(team.trading).toMatchObject({ mood: "good", headline: "Waiting for a signal" });
    expect(team.trading.detail).toContain("1 account active");
    expect(team.futures).toMatchObject({ mood: "busy", headline: "1 open trade" });
    expect(briefTeam({ ...facts, accounts: [account()] }).futures.detail).toBe(
      "Open a Futures practice account and I'll start trading it.",
    );
  });

  test("a failed request is never shown as an empty or healthy answer", () => {
    const team = briefTeam({
      apiOnline: false,
      data: null,
      accounts: null,
      backtests: null,
      market: null,
      news: null,
      carry: null,
      lina: null,
      now: NOW,
    });
    expect(team.systems.mood).toBe("alert");
    for (const id of ["data", "news", "markets", "research", "trading", "futures", "arbitrage", "behaviour", "risk", "finance"] as const) {
      expect(team[id].mood).toBe("away");
    }
  });

  test("the news reader counts one day and notices silence", () => {
    expect(briefTeam(facts).news).toMatchObject({ mood: "good", headline: "2 headlines" });
    expect(briefTeam(facts).news.detail).toContain("Federal Reserve");
    expect(briefTeam({ ...facts, now: NOW + 4 * 3_600_000 }).news.mood).toBe("warning");
    expect(briefTeam({ ...facts, news: { lastArrivedAt: null, headlines: [] } }).news.mood).toBe("busy");
  });

  test("the analyst reports unusual events with the news reader's count", () => {
    expect(briefTeam(facts).markets).toMatchObject({ mood: "good", headline: "0 rising, 1 falling" });
    expect(briefTeam({ ...facts, market: market({ direction: "unclear" }) }).markets.headline).toBe("No clear direction");
    const unusual = { ...facts, market: market({ events: ["big-fall"] }) };
    expect(briefTeam(unusual).markets).toMatchObject({
      mood: "warning",
      detail: "SOL fell at least 8% in 24 hours. Nora has 1 headline about it, none with strong evidence.",
    });
    const level = (value: TrustLevel) => ({
      ...unusual,
      news: {
        ...news,
        headlines: news.headlines.map((item) => ({ ...item, trust: { ...item.trust, level: value } })),
      },
    });
    expect(briefTeam(level("several")).markets.detail).toContain("1 headline about it, 1 with strong evidence.");
    expect(briefTeam(level("careful")).markets.detail).toBe("SOL fell at least 8% in 24 hours.");
    // Without news, the market report still works.
    expect(briefTeam({ ...unusual, news: null }).markets.detail).toBe("SOL fell at least 8% in 24 hours.");
  });

  test("the analyst separates news by evidence and leaves out doubtful headlines", () => {
    const item = (title: string, level: TrustLevel, symbols: string[]) => ({
      ...news.headlines[0],
      title,
      symbols,
      trust: { level, reason: "", supporters: [] },
    });
    const result = newsForCoin(
      [
        item("Market, official", "official", []),
        item("SOL rumour", "careful", ["SOLUSDT"]),
        item("SOL, several", "several", ["SOLUSDT"]),
        item("BTC, several", "several", ["BTCUSDT"]),
        item("SOL, unconfirmed", "unconfirmed", ["SOLUSDT"]),
      ],
      "SOLUSDT",
    );
    expect(result.strong.map(({ title }) => title)).toEqual(["SOL, several", "Market, official"]);
    expect(result.unconfirmed.map(({ title }) => title)).toEqual(["SOL, unconfirmed"]);
    expect(result.leftOut).toBe(1);
  });

  test("the analyst never presents old or missing prices as current", () => {
    expect(briefTeam({ ...facts, now: NOW + 3 * 3_600_000 }).markets.headline).toBe("Prices are old");
    const empty = { ...market(), coins: [{ symbol: "SOLUSDT", report: null }] };
    expect(briefTeam({ ...facts, market: empty }).markets.headline).toBe("Waiting for data");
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
  // Futures are replayed hour by hour, and that history is shorter.
  for (const interval of BACKTEST_INTERVALS) {
    expect(availablePeriods(interval, "usdm").length).toBeGreaterThan(0);
  }
  expect(availablePeriods("1d", "usdm").map(({ days }) => days)).toEqual([365, 730]);
  expect(availablePeriods("4h", "usdm").map(({ days }) => days)).toEqual([90, 180, 365, 730]);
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
    const backtest = {
      symbol: "BTCUSDT",
      marketType: "usdm",
      strategyName: "EMA Trend Pullback Long/Short",
      interval: "1h",
      initialCapital: 1000,
    };
    expect((await send("backtests", "POST", backtest)).calls).toEqual([
      { url: "http://localhost:4000/api/backtests", body: JSON.stringify(backtest) },
    ]);
    const requests = [
      await send("paper-trading/accounts", "POST", { name: "A", symbol: "BTCUSDT", marketType: "spot" }),
      await send("market/data-status"),
      await send("market/report"),
      await send("market/carry"),
      await send("news"),
      await send("research/discovery"),
      await send("backtests?limit=20"),
      await send("backtests/a3785a19-8efc-4c7f-99a6-6489a5c1a745"),
    ];
    expect(requests.map(({ calls }) => calls[0]?.url.replace("http://localhost:4000", ""))).toEqual([
      "/api/paper-trading/accounts",
      "/api/market/data-status",
      "/api/market/report",
      "/api/market/carry",
      "/api/news",
      "/api/research/discovery",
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
      await send("news?limit=9"),
      await send("paper-trading/skipped?limit=500"),
      await send("paper-trading/pause-all?now=1", "POST"),
      await send("paper-trading/pause-all", "POST", { all: true }),
      await send("paper-trading/portfolios/not-an-id", "PATCH", { status: "paused" }),
      await send("paper-trading/portfolios/a3785a19-8efc-4c7f-99a6-6489a5c1a745", "PATCH", { status: "stopped" }),
    ]) {
      expect(attempt).toEqual({ status: 400, calls: [] });
    }
  });

  test("forwards Rhea's safety requests", async () => {
    const id = "a3785a19-8efc-4c7f-99a6-6489a5c1a745";
    expect((await send("paper-trading/skipped?limit=30")).calls[0].url).toBe(
      "http://localhost:4000/api/paper-trading/skipped?limit=30",
    );
    expect((await send("paper-trading/pause-all", "POST")).calls).toEqual([
      { url: "http://localhost:4000/api/paper-trading/pause-all", body: undefined },
    ]);
    expect((await send(`paper-trading/portfolios/${id}`, "PATCH", { status: "active" })).calls).toEqual([
      { url: `http://localhost:4000/api/paper-trading/portfolios/${id}`, body: JSON.stringify({ status: "active" }) },
    ]);
  });
});

test("every skip reason the engine and worker give has words", () => {
  for (const code of [
    "PAUSED", "NO_STRATEGY", "RISK_LOCK", "NO_STOP", "STOP_PASSED", "DRAWDOWN_LIMIT",
    "DAILY_LOSS_LIMIT", "BELOW_MIN_QUANTITY", "BELOW_MIN_NOTIONAL", "NO_SIZE",
  ]) {
    expect(describeSkip(code)).not.toBe(code);
  }
  expect(describeSkip("SOMETHING_NEW")).toBe("SOMETHING_NEW");
});
