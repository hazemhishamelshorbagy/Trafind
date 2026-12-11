/**
 * What: Tests the forward-test portfolio runner with stubbed storage and the real strategies:
 * official coin choices, account creation, the data gate, and selling new contracts.
 * Why: A portfolio decision is committed and cannot be undone; a wrong account, start hour or
 * ranking would spoil the 26 weeks.
 */
import { describe, expect, test, vi } from "vitest";
import type { Candle, Strategy } from "@trafind/trading-core";
import {
  createPortfolioRunner,
  hasEveryHour,
  type ContractRecord,
  type PortfolioRecord,
  type PortfolioRunnerDependencies,
} from "../portfolio-runner.service.js";
import type { PaperAccountRecord } from "../paper-trading.service.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONDAY = Date.UTC(2026, 11, 14);
const COINS = Array.from({ length: 8 }, (_, index) => `C${index}USDT`);

function hourly(from: number, through: number, growth: number): Candle[] {
  const candles: Candle[] = [];
  for (let time = from; time <= through; time += HOUR) {
    const price = 100 * (1 + growth) ** Math.floor((time - from) / DAY);
    candles.push({ openTime: new Date(time), closeTime: new Date(time + HOUR - 1), open: price, high: price, low: price, close: price, volume: 1 });
  }
  return candles;
}

function account(fields: Partial<PaperAccountRecord> & { symbol: string }): PaperAccountRecord {
  return {
    id: fields.symbol,
    status: "ACTIVE",
    assetQuantity: 0,
    pendingAction: null,
    lastProcessedOpenTime: new Date(MONDAY - 2 * HOUR),
    ...fields,
  } as unknown as PaperAccountRecord;
}

function setup(portfolio: Partial<PortfolioRecord>, overrides: Partial<PortfolioRunnerDependencies> = {}) {
  let accounts: PaperAccountRecord[] = [];
  const processed: { symbol: string; strategy: Strategy; allow: boolean }[] = [];
  const deps = {
    findPortfolios: vi.fn(async (): Promise<PortfolioRecord[]> => [
      { id: "p", name: "Felix A", idea: "WEEKLY_LONG_SHORT", status: "ACTIVE", capitalPerCoin: "1000", startsAt: new Date(MONDAY), ...portfolio },
    ]),
    findAccounts: vi.fn(async () => accounts),
    createAccount: vi.fn(async (input: Parameters<PortfolioRunnerDependencies["createAccount"]>[0]) => {
      accounts = [...accounts, account({ symbol: input.symbol, status: input.status ?? "ACTIVE", lastProcessedOpenTime: input.lastProcessedOpenTime })];
    }),
    findContracts: vi.fn(async (): Promise<ContractRecord[]> => []),
    findUniverseAt: vi.fn(async (chosenAt: Date) => (chosenAt.getTime() === MONDAY ? COINS : [])),
    chooseUniverse: vi.fn(async () => COINS),
    findHourly: vi.fn(async (symbol: string, start: Date, end: Date) =>
      hourly(Math.ceil(start.getTime() / HOUR) * HOUR, end.getTime() - HOUR, (Number(symbol[1]) - 4) / 100),
    ),
    process: vi.fn(async (record: PaperAccountRecord, strategy: Strategy, allow: boolean) => {
      processed.push({ symbol: record.symbol, strategy, allow });
    }),
    now: () => new Date(MONDAY + 10 * 60_000),
    ...overrides,
  } satisfies PortfolioRunnerDependencies;
  return { deps, runner: createPortfolioRunner(deps), processed, setAccounts: (next: PaperAccountRecord[]) => (accounts = next) };
}

/** The decision a strategy makes on the hour that closes at `close`. */
function decide(strategy: Strategy, close: number, price = 100) {
  const candle = { openTime: new Date(close - HOUR), closeTime: new Date(close - 1), open: price, high: price, low: price, close: price, volume: 1 };
  return strategy.analyze([candle], "FLAT").action;
}

describe("weekly long-short portfolio", () => {
  test("before the start nothing is chosen, created or processed", async () => {
    const { deps, runner, processed } = setup({}, { now: () => new Date(MONDAY - HOUR) });
    expect(await runner.prepare()).toEqual([]);
    const [report] = await runner.run();
    expect(report.created).toEqual([]);
    expect(processed).toEqual([]);
    expect(deps.chooseUniverse).not.toHaveBeenCalled();
  });

  test("prepare makes only the due choices that are missing", async () => {
    const { deps, runner } = setup({}, { findUniverseAt: vi.fn(async () => []), now: () => new Date(MONDAY + 13 * 7 * DAY + HOUR) });
    const made = await runner.prepare();
    expect(made.map(({ chosenAt }) => chosenAt.getTime())).toEqual([MONDAY, MONDAY + 13 * 7 * DAY]);
    expect(deps.chooseUniverse).toHaveBeenCalledTimes(2);
  });

  test("creates one account per chosen coin that processes from the Sunday's last hour", async () => {
    const { deps, runner, processed } = setup({});
    const [report] = await runner.run();
    expect(report.created).toEqual(COINS);
    expect(deps.createAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        portfolioId: "p",
        name: "Felix A C0USDT",
        symbol: "C0USDT",
        strategyName: "Weekly long-short",
        initialCapital: 1000,
        feeRate: 0.0005,
        lastProcessedOpenTime: new Date(MONDAY - 2 * HOUR),
      }),
    );
    expect(processed.map(({ symbol }) => symbol)).toEqual(COINS);
    expect(processed.every(({ allow }) => allow)).toBe(true);
  });

  test("the Sunday ranking buys the 4 strongest and sells the 4 weakest at Monday's open", async () => {
    const { runner, processed } = setup({});
    await runner.run();
    const decisions = Object.fromEntries(processed.map(({ symbol, strategy }) => [symbol, decide(strategy, MONDAY)]));
    expect(decisions).toEqual({
      C0USDT: "SELL", C1USDT: "SELL", C2USDT: "SELL", C3USDT: "SELL",
      C4USDT: "BUY", C5USDT: "BUY", C6USDT: "BUY", C7USDT: "BUY",
    });
    // Out after a stop: no entry later in the week.
    expect(decide(processed[7].strategy, MONDAY + 5 * HOUR)).toBe("HOLD");
  });

  test("waits, without processing, while a chosen coin's candles are incomplete", async () => {
    const { runner, processed } = setup({}, {
      findHourly: vi.fn(async (symbol: string, start: Date, end: Date) =>
        hourly(Math.ceil(start.getTime() / HOUR) * HOUR, end.getTime() - HOUR, 0).filter(
          ({ openTime }) => symbol !== "C3USDT" || openTime.getTime() !== MONDAY - 30 * HOUR,
        ),
      ),
    });
    const [report] = await runner.run();
    expect(report.waitingFor).toEqual(["C3USDT"]);
    expect(processed).toEqual([]);
  });

  test("a missing official choice fails the portfolio instead of trading without it", async () => {
    const { runner, processed } = setup({}, { findUniverseAt: vi.fn(async () => []) });
    const [report] = await runner.run();
    expect(report.failures[0].symbol).toBe("*");
    expect(processed).toEqual([]);
  });

  test("one account failing does not stop the others, and a paused portfolio only manages risk", async () => {
    const process = vi.fn(async (record: PaperAccountRecord, _strategy: Strategy, _allow: boolean) => {
      if (record.symbol === "C2USDT") {
        throw new Error("gap");
      }
    });
    const { runner } = setup({ status: "PAUSED" }, { process });
    const [report] = await runner.run();
    expect(report.failures.map(({ symbol }) => symbol)).toEqual(["C2USDT"]);
    expect(process).toHaveBeenCalledTimes(8);
    expect(process.mock.calls.every(([, , allow]) => allow === false)).toBe(true);
  });
});

describe("new listing portfolio", () => {
  const listing = (symbol: string, onboardAt: number, underlyingType = "COIN"): ContractRecord => ({ symbol, underlyingType, onboardAt: new Date(onboardAt), status: "TRADING" });
  const portfolio: Partial<PortfolioRecord> = { name: "Felix B", idea: "NEW_LISTING_SHORT" };

  test("opens an account once the hour that decides the entry has closed", async () => {
    const listed = MONDAY + DAY + 9 * HOUR;
    const entry = MONDAY + 3 * DAY;
    const contracts = vi.fn(async () => [listing("NEWUSDT", listed), listing("OLDUSDT", MONDAY - DAY), listing("TSLAUSDT", listed, "EQUITY")]);

    const early = setup(portfolio, { findContracts: contracts, now: () => new Date(entry - 10 * 60_000) });
    expect((await early.runner.run())[0].created).toEqual([]);

    const { runner, deps, processed } = setup(portfolio, { findContracts: contracts, now: () => new Date(entry + 10 * 60_000) });
    const [report] = await runner.run();
    expect(report.created).toEqual(["NEWUSDT"]);
    expect(deps.createAccount).toHaveBeenCalledWith(
      expect.objectContaining({ symbol: "NEWUSDT", strategyName: "New listing short", lastProcessedOpenTime: new Date(entry - 2 * HOUR), status: "ACTIVE" }),
    );
    expect(decide(processed[0].strategy, entry)).toBe("SELL");
  });

  test("with 20 open, a new contract gets a paused account so it is never sold later", async () => {
    const entry = MONDAY + 3 * DAY;
    const { runner, deps, setAccounts, processed } = setup(portfolio, {
      findContracts: vi.fn(async () => [
        ...Array.from({ length: 20 }, (_, index) => listing(`OPEN${index}USDT`, MONDAY)),
        listing("LATEUSDT", MONDAY + DAY),
      ]),
      now: () => new Date(entry + HOUR),
    });
    setAccounts(Array.from({ length: 20 }, (_, index) => account({ symbol: `OPEN${index}USDT`, assetQuantity: -1 as never })));
    const [report] = await runner.run();
    expect(report.skippedListings).toEqual(["LATEUSDT"]);
    expect(deps.createAccount).toHaveBeenCalledWith(expect.objectContaining({ symbol: "LATEUSDT", status: "PAUSED" }));
    expect(processed.map(({ symbol }) => symbol)).not.toContain("LATEUSDT");
  });
});

test("hasEveryHour", () => {
  const candles = hourly(MONDAY, MONDAY + 5 * HOUR, 0);
  expect(hasEveryHour(candles, MONDAY, MONDAY + 5 * HOUR)).toBe(true);
  expect(hasEveryHour(candles, MONDAY - 30 * 60_000, MONDAY + 5 * HOUR)).toBe(true);
  expect(hasEveryHour(candles, MONDAY, MONDAY + 6 * HOUR)).toBe(false);
  expect(hasEveryHour(candles.filter((_, index) => index !== 2), MONDAY, MONDAY + 5 * HOUR)).toBe(false);
});
