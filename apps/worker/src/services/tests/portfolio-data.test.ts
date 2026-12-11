/**
 * What: Tests forward test 1's data collection: contract parsing, the choice of coins,
 * which symbols are followed, and that each step runs once per hour or day.
 * Why: The portfolio trades coins outside TRADING_SYMBOLS; a missed listing or a wrong
 * choice would change the test, and too many requests could hit Binance's limits.
 */
import { describe, expect, test, vi } from "vitest";
import { parseFuturesContracts } from "../../clients/binance-exchange-info.client.js";
import {
  createPortfolioDataSync,
  MAX_PORTFOLIO_SYMBOLS,
  mondayBefore,
  recentListings,
  type PortfolioDataDependencies,
  type StoredContract,
} from "../portfolio-data.service.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Friday 2026-12-11 10:30 UTC.
const NOW = new Date(Date.UTC(2026, 11, 11, 10, 30));

describe("parseFuturesContracts", () => {
  test("keeps USDT perpetuals with Binance's labels and skips the rest", () => {
    const contracts = parseFuturesContracts({
      symbols: [
        { symbol: "BTCUSDT", contractType: "PERPETUAL", quoteAsset: "USDT", underlyingType: "COIN", underlyingSubType: ["PoW"], onboardDate: 1569398400000, status: "TRADING" },
        { symbol: "TSLAUSDT", contractType: "PERPETUAL", quoteAsset: "USDT", underlyingType: "EQUITY", underlyingSubType: [], onboardDate: 1760000000000, status: "TRADING" },
        { symbol: "BTCUSDT_261225", contractType: "CURRENT_QUARTER", quoteAsset: "USDT", onboardDate: 1, status: "TRADING" },
        { symbol: "BTCUSDC", contractType: "PERPETUAL", quoteAsset: "USDC", onboardDate: 1, status: "TRADING" },
        { symbol: "BROKEN", contractType: "PERPETUAL", quoteAsset: "USDT", status: "TRADING" },
      ],
    });
    expect(contracts).toEqual([
      { symbol: "BTCUSDT", underlyingType: "COIN", underlyingSubTypes: ["PoW"], onboardAt: new Date(1569398400000), status: "TRADING" },
      { symbol: "TSLAUSDT", underlyingType: "EQUITY", underlyingSubTypes: [], onboardAt: new Date(1760000000000), status: "TRADING" },
    ]);
  });

  test("a response without a symbol list fails instead of looking empty", () => {
    expect(() => parseFuturesContracts({})).toThrow();
  });
});

describe("dates and listings", () => {
  test("mondayBefore", () => {
    expect(mondayBefore(NOW)).toEqual(new Date(Date.UTC(2026, 11, 7)));
    expect(mondayBefore(new Date(Date.UTC(2026, 11, 7)))).toEqual(new Date(Date.UTC(2026, 11, 7)));
    expect(mondayBefore(new Date(Date.UTC(2026, 11, 13, 23)))).toEqual(new Date(Date.UTC(2026, 11, 7)));
  });

  test("recent listings are trading coin contracts from the last 95 days, newest first", () => {
    const contract = (symbol: string, daysAgo: number, extra: Partial<StoredContract> = {}): StoredContract => ({
      symbol,
      underlyingType: "COIN",
      onboardAt: new Date(NOW.getTime() - daysAgo * DAY),
      status: "TRADING",
      ...extra,
    });
    expect(
      recentListings(
        [
          contract("OLDUSDT", 96),
          contract("AUSDT", 90),
          contract("BUSDT", 2),
          contract("SHAREUSDT", 3, { underlyingType: "EQUITY" }),
          contract("SOONUSDT", -1, { status: "PENDING_TRADING" }),
          contract("GONEUSDT", 10, { status: "SETTLING" }),
        ],
        NOW,
      ),
    ).toEqual(["BUSDT", "AUSDT"]);
  });
});

function setup(overrides: Partial<PortfolioDataDependencies> = {}) {
  let now = NOW;
  const coins: StoredContract[] = Array.from({ length: 25 }, (_, index) => ({
    symbol: `C${String(index).padStart(2, "0")}USDT`,
    underlyingType: "COIN",
    onboardAt: new Date(NOW.getTime() - 400 * DAY),
    status: "TRADING",
  }));
  const contracts: StoredContract[] = [
    ...coins,
    { symbol: "NEWUSDT", underlyingType: "COIN", onboardAt: new Date(NOW.getTime() - 5 * DAY - 7 * HOUR), status: "TRADING" },
    { symbol: "GOLDUSDT", underlyingType: "COMMODITY", onboardAt: new Date(NOW.getTime() - 400 * DAY), status: "TRADING" },
  ];
  let universe: { chosenAt: Date | null; symbols: string[] } = { chosenAt: null, symbols: [] };
  const deps = {
    fetchContracts: vi.fn(async () => []),
    saveContracts: vi.fn(async () => ["NEWUSDT"]),
    findContracts: vi.fn(async () => contracts),
    findUniverse: vi.fn(async () => universe),
    findOpenSymbols: vi.fn(async (): Promise<string[]> => []),
    saveUniverse: vi.fn(async (chosenAt: Date, entries: { symbol: string }[]) => {
      universe = { chosenAt, symbols: entries.map(({ symbol }) => symbol) };
      return entries.length;
    }),
    fetchDailyVolumes: vi.fn(async (symbol: string) => Array.from({ length: 30 }, () => Number(symbol.slice(1, 3)))),
    collect: vi.fn(async () => ({ totalReceived: 0, totalValid: 0, totalSaved: 0, totalSkipped: 0 })),
    repair: vi.fn(async () => ({ repaired: 0, remaining: 0 })),
    syncFunding: vi.fn(async () => undefined),
    syncRules: vi.fn(async () => undefined),
    now: () => now,
    ...overrides,
  } satisfies PortfolioDataDependencies;
  return { deps, sync: createPortfolioDataSync(deps), setNow: (time: Date) => (now = time) };
}

describe("syncPortfolioData", () => {
  test("chooses 20 coins on the latest Monday from volume before it, then follows them and new listings", async () => {
    const { deps, sync } = setup();
    const report = await sync();

    const monday = new Date(Date.UTC(2026, 11, 7));
    expect(report.universeChosenAt).toEqual(monday);
    expect(report.newContracts).toEqual(["NEWUSDT"]);
    expect(deps.fetchDailyVolumes).toHaveBeenCalledTimes(25);
    expect(deps.fetchDailyVolumes).toHaveBeenCalledWith("C00USDT", monday.getTime() - 30 * DAY, monday.getTime());
    expect(report.universe).toHaveLength(20);
    expect(report.universe[0]).toBe("C24USDT");
    expect(report.universe).not.toContain("C04USDT");
    expect(report.symbols).toEqual([...report.universe, "NEWUSDT"]);
    expect(vi.mocked(deps.saveUniverse).mock.calls[0][1][0]).toEqual({ symbol: "C24USDT", medianVolume: "24" });
  });

  test("a new contract's history starts on its first full UTC day", async () => {
    const { deps, sync } = setup();
    await sync();
    const listedDay = Math.ceil((NOW.getTime() - 5 * DAY - 7 * HOUR) / DAY) * DAY;
    expect(deps.collect).toHaveBeenCalledWith(
      expect.objectContaining({ symbol: "NEWUSDT", interval: "1h", marketType: "USD_M_FUTURES", startTime: listedDay }),
    );
    expect(deps.collect).toHaveBeenCalledWith(
      expect.objectContaining({ symbol: "C24USDT", interval: "1d", startTime: NOW.getTime() - 60 * DAY }),
    );
  });

  test("hourly steps run once an hour and daily ones once a day", async () => {
    const { deps, sync, setNow } = setup();
    await sync();
    const followed = 21;
    expect(deps.collect).toHaveBeenCalledTimes(2 * followed);
    expect(deps.repair).toHaveBeenCalledTimes(2 * followed);
    expect(deps.syncFunding).toHaveBeenCalledTimes(followed);

    setNow(new Date(NOW.getTime() + 5 * 60_000));
    await sync();
    expect(deps.collect).toHaveBeenCalledTimes(2 * followed);
    expect(deps.fetchContracts).toHaveBeenCalledTimes(1);

    setNow(new Date(NOW.getTime() + HOUR));
    await sync();
    expect(deps.collect).toHaveBeenCalledTimes(3 * followed);
    expect(deps.syncFunding).toHaveBeenCalledTimes(2 * followed);
    expect(deps.repair).toHaveBeenCalledTimes(2 * followed);
    expect(deps.syncRules).toHaveBeenCalledTimes(followed);
    expect(deps.fetchContracts).toHaveBeenCalledTimes(2);
    // The stored choice is used, not made again.
    expect(deps.saveUniverse).toHaveBeenCalledTimes(1);
  });

  test("one coin failing is reported and retried, and the others still run", async () => {
    const collect = vi.fn(async ({ symbol }: { symbol: string }) => {
      if (symbol === "C10USDT") {
        throw new Error("timeout");
      }
      return { totalReceived: 0, totalValid: 0, totalSaved: 0, totalSkipped: 0 };
    });
    const { sync, setNow } = setup({ collect: collect as unknown as PortfolioDataDependencies["collect"] });
    const report = await sync();
    expect(report.failures.map(({ symbol, step }) => `${symbol}:${step}`)).toEqual(["C10USDT:1h", "C10USDT:1d"]);
    expect(collect).toHaveBeenCalledWith(expect.objectContaining({ symbol: "NEWUSDT" }));

    setNow(new Date(NOW.getTime() + 5 * 60_000));
    collect.mockClear();
    await sync();
    expect(collect.mock.calls.map(([{ symbol }]) => symbol)).toEqual(["C10USDT", "C10USDT"]);
  });

  test("a failed volume read stops the choice instead of choosing without a coin", async () => {
    const { deps, sync } = setup({
      fetchDailyVolumes: vi.fn(async (symbol: string) => {
        if (symbol === "C03USDT") {
          throw new Error("timeout");
        }
        return [1];
      }),
    });
    await expect(sync()).rejects.toThrow("timeout");
    expect(deps.saveUniverse).not.toHaveBeenCalled();
  });

  test("missing candles after the daily repair are reported", async () => {
    const { sync } = setup({ repair: vi.fn(async ({ symbol, interval }) => ({ repaired: 0, remaining: symbol === "NEWUSDT" && interval === "1h" ? 3 : 0 })) });
    const report = await sync();
    expect(report.missing).toEqual([{ symbol: "NEWUSDT", interval: "1h", remaining: 3 }]);
  });

  test("never follows more than the limit; the chosen coins come first", async () => {
    const many: StoredContract[] = Array.from({ length: MAX_PORTFOLIO_SYMBOLS + 5 }, (_, index) => ({
      symbol: `N${index}USDT`,
      underlyingType: "COIN",
      onboardAt: new Date(NOW.getTime() - (index + 1) * HOUR),
      status: "TRADING",
    }));
    const { sync } = setup({
      findUniverse: vi.fn(async () => ({ chosenAt: new Date(0), symbols: ["BTCUSDT"] })),
      findContracts: vi.fn(async () => many),
    });
    const report = await sync();
    expect(report.symbols).toHaveLength(MAX_PORTFOLIO_SYMBOLS);
    expect(report.symbols[0]).toBe("BTCUSDT");
    expect(report.dropped).toHaveLength(6);
  });
});

test("coins of portfolio accounts with an open position stay followed after they leave the choice", async () => {
  const { sync } = setup({ findOpenSymbols: vi.fn(async () => ["LEFTUSDT"]) });
  const report = await sync();
  expect(report.symbols).toContain("LEFTUSDT");
});
