/**
 * What: Replays forward test 1 from Binance's archive with the shared engine, compares its orders
 * with Felix's live accounts, and applies the pass rules at double costs.
 * Why: docs/strategy-research.md decides with this replay, which must open what the live accounts
 * opened. It only reads the database; history goes to a local folder.
 *
 *   pnpm forward-test:replay                          up to the start of yesterday (UTC)
 *   pnpm forward-test:replay --through 2027-01-11     up to that day's start
 *   pnpm forward-test:replay --trial 2026-09-07       mechanics only: past weeks from that Monday,
 *                                                     coins chosen in memory, nothing compared
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  findFuturesContracts,
  findFuturesUniverseAt,
  findPortfolioAccounts,
  findPortfolioOrders,
  findPortfoliosToRun,
  findSymbolRules,
  prisma,
} from "@trafind/database";
import {
  END_OF_BACKTEST_REASON,
  FORWARD_TEST,
  getForwardTestConfig,
  getForwardTestEnd,
  getListingDay,
  getUniverseChoiceTimes,
  isForwardTestListing,
  replayNewListings,
  replayWeeklyLongShort,
  type BacktestResult,
  type ReplayMarket,
  type UniverseChoice,
} from "@trafind/trading-core";
import { downloadCandles, downloadFunding, inParallel, loadHistoryCandles, loadHistoryFunding, type HistoryRange } from "../backtesting/study-history.js";
import { chooseAndSaveUniverse, readDailyVolumes } from "../services/portfolio-data.service.js";
import { judgeListingIdea, judgeWeeklyIdea, matchOrders, type OrderFill, type RuleCheck } from "./forward-test-review.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
/** The ranking needs the close 21 days before a Sunday; two more days to spare. */
const RANKING_DAYS = 23;
const FOLDER = fileURLToPath(new URL("../../.study-cache/forward-test-1/", import.meta.url));

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? undefined : process.argv[index + 1];
}
const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const pct = (value: number) => `${(100 * value).toFixed(1)}%`;

interface Loaded extends ReplayMarket {
  missingHours: number[];
  missingFunding: number;
  lastHour: number | null;
}

/** Archived hourly candles and funding of `range`; missing hours are filled for fills only. */
async function loadMarkets(symbols: string[], rangeOf: (symbol: string) => HistoryRange): Promise<Map<string, Loaded>> {
  await inParallel(symbols, async (symbol) => {
    await downloadCandles(symbol, "USD_M_FUTURES", "1h", rangeOf(symbol), FOLDER);
    await downloadFunding(symbol, rangeOf(symbol), FOLDER);
  }, 3);
  const markets = new Map<string, Loaded>();
  for (const symbol of symbols) {
    const { candles, missing } = loadHistoryCandles(symbol, "USD_M_FUTURES", "1h", rangeOf(symbol), FOLDER);
    const gaps = new Set(missing);
    // The engine needs an event at every 8-hour mark; a missing one counts as zero and is reported.
    const funding = loadHistoryFunding(symbol, rangeOf(symbol), candles, FOLDER);
    markets.set(symbol, {
      hourly: candles,
      ranked: candles.filter(({ openTime }) => !gaps.has(openTime.getTime())),
      funding: funding.rates,
      rules: await findSymbolRules(symbol, "USD_M_FUTURES"),
      missingHours: missing,
      missingFunding: funding.missing.length,
      lastHour: candles.at(-1)?.openTime.getTime() ?? null,
    });
  }
  return markets;
}

/** Orders of the replay at normal costs, as the live accounts store them. */
function replayOrders(accounts: { symbol: string; result: BacktestResult | null }[], before: number): OrderFill[] {
  return accounts.flatMap(({ symbol, result }) =>
    (result?.fills ?? [])
      .filter((fill) => fill.action !== "FUNDING" && fill.reason !== END_OF_BACKTEST_REASON && fill.candleOpenTime.getTime() < before)
      .map((fill) => ({ symbol, time: fill.candleOpenTime.getTime(), action: fill.action as "BUY" | "SELL", price: fill.executionPrice, reason: fill.reason })),
  );
}

/** Live orders before the hour every running account has processed, against the replay's. */
async function compareWithLive(portfolioId: string, through: number, replayed: { symbol: string; result: BacktestResult | null }[]) {
  const running = (await findPortfolioAccounts(portfolioId)).filter(({ status }) => status === "ACTIVE");
  const until = Math.min(through, ...running.map(({ lastProcessedOpenTime }) => (lastProcessedOpenTime?.getTime() ?? 0) + HOUR_MS));
  const live = (await findPortfolioOrders(portfolioId, new Date(until))).map(
    (order): OrderFill => ({
      symbol: order.account.symbol,
      time: order.candleOpenTime.getTime(),
      action: order.action as "BUY" | "SELL",
      price: Number(order.executionPrice),
      reason: order.reason,
    }),
  );
  return { until, ...matchOrders(live, replayOrders(replayed, until)) };
}

function printChecks(title: string, checks: RuleCheck[], verdict: string) {
  console.log(`\n${title}: ${verdict}`);
  for (const { rule, text, value, passed } of checks) {
    console.log(`  ${passed ? "ok  " : "MISS"} ${rule}. ${text}: ${value}`);
  }
}

function printMatch(name: string, match: Awaited<ReturnType<typeof compareWithLive>> | null) {
  if (!match) {
    return;
  }
  const same = match.onlyLive.length === 0 && match.onlyReplay.length === 0;
  console.log(
    `  ${name} live vs replay before ${new Date(match.until).toISOString()}: ${match.matched} orders match, ` +
      `${match.onlyLive.length} only live, ${match.onlyReplay.length} only replayed, largest price gap ${pct(match.largestPriceGap)}` +
      (same ? "" : "  <- explain before deciding"),
  );
  for (const fill of [...match.onlyLive.map((f) => ({ ...f, where: "live" })), ...match.onlyReplay.map((f) => ({ ...f, where: "replay" }))].slice(0, 20)) {
    console.log(`    only ${fill.where}: ${fill.symbol} ${fill.action} ${new Date(fill.time).toISOString()} ${fill.reason}`);
  }
}

async function main() {
  const trialDay = readOption("trial");
  const portfolios = trialDay ? [] : await findPortfoliosToRun();
  const weekly = portfolios.find(({ idea }) => idea === "WEEKLY_LONG_SHORT");
  const listing = portfolios.find(({ idea }) => idea === "NEW_LISTING_SHORT");
  const startsAt = trialDay ? new Date(`${trialDay}T00:00:00Z`) : weekly?.startsAt;
  if (!startsAt) {
    throw new Error("No forward-test portfolio has a start; run pnpm forward-test first");
  }
  if (trialDay && startsAt.getUTCDay() !== 1) {
    throw new Error("A trial starts on a Monday");
  }
  const end = getForwardTestEnd(startsAt).getTime();
  const throughDay = readOption("through");
  const through = Math.min(end, throughDay ? Date.parse(`${throughDay}T00:00:00Z`) : Math.floor(Date.now() / DAY_MS) * DAY_MS - DAY_MS);
  console.log(
    `${trialDay ? "TRIAL, mechanics only and never judged" : "Forward test 1"}: ${day(startsAt.getTime())} to ${day(end)}, replayed up to ${new Date(through).toISOString()}`,
  );
  if (through <= startsAt.getTime() + DAY_MS) {
    console.log("Nothing to replay yet: the archive has no full day of the test.");
    return;
  }
  const contracts = await findFuturesContracts();

  // Idea A: the official choices, or in a trial the same choice made in memory.
  const choices: UniverseChoice[] = [];
  for (const chosenAt of getUniverseChoiceTimes(startsAt).filter((time) => time.getTime() <= through)) {
    const symbols = trialDay
      ? await chooseAndSaveUniverse({ fetchDailyVolumes: readDailyVolumes, saveUniverse: async () => 0 }, contracts, chosenAt)
      : await findFuturesUniverseAt(chosenAt);
    if (symbols.length === 0) {
      throw new Error(`No choice of coins stored for ${chosenAt.toISOString()}`);
    }
    choices.push({ chosenAt, symbols });
  }
  const coins = [...new Set([...choices.flatMap(({ symbols }) => symbols), "BTCUSDT"])];
  const weeklyRange = { start: startsAt.getTime() - RANKING_DAYS * DAY_MS, end: through };
  const coinMarkets = await loadMarkets(coins, () => weeklyRange);
  const weeklyReplay = (costs: 1 | 2) =>
    replayWeeklyLongShort({ startsAt, through, choices, markets: coinMarkets, config: getForwardTestConfig(costs) });
  const [normalA, doubleA] = [weeklyReplay(1), weeklyReplay(2)];

  // Idea B: every new coin contract whose entry hour has started.
  const listed = contracts.filter((contract) => isForwardTestListing(contract, startsAt));
  const listingMarkets = await loadMarkets(
    listed.map(({ symbol }) => symbol),
    (symbol) => ({ start: getListingDay(listed.find((contract) => contract.symbol === symbol)!.onboardAt), end: through }),
  );
  const listingReplay = (costs: 1 | 2) =>
    replayNewListings({ startsAt, through, contracts, markets: listingMarkets, config: getForwardTestConfig(costs) });
  const [normalB, doubleB] = [listingReplay(1), listingReplay(2)];

  // Data the replay had to fill in, within the hours it used.
  console.log("\nData");
  for (const [symbol, market] of [...coinMarkets, ...listingMarkets]) {
    const used = market.missingHours.filter((time) => time >= startsAt.getTime() - RANKING_DAYS * DAY_MS);
    const short = market.lastHour !== null && market.lastHour < through - HOUR_MS;
    if (used.length || market.missingFunding || market.lastHour === null || short) {
      console.log(
        `  ${symbol}: ${used.length} missing hours, ${market.missingFunding} missing funding events, ` +
          `last hour ${market.lastHour === null ? "none" : new Date(market.lastHour).toISOString()}`,
      );
    }
  }

  const btc = new Map(coinMarkets.get("BTCUSDT")!.hourly.map(({ closeTime, close }) => [closeTime.getTime(), close]));
  let lastBtc = 0;
  const bitcoin = doubleA.curve.map(({ time }) => (lastBtc = btc.get(time) ?? lastBtc));
  const weeklyJudged = judgeWeeklyIdea({
    capital: doubleA.capital,
    curve: doubleA.curve.map(({ equity }) => equity),
    bitcoin,
    positions: doubleA.accounts.reduce((sum, { result }) => sum + (result?.trades.length ?? 0), 0),
  });
  const judgedUntil = startsAt.getTime() + FORWARD_TEST.judgedListingWeeks * WEEK_MS;
  const listingJudged = judgeListingIdea(
    doubleB
      .filter(({ entry, skipped, result }) => entry < judgedUntil && !skipped && result)
      .map(({ result }) => ({
        pnl: result!.trades.reduce((sum, { pnl }) => sum + pnl, 0),
        stopped: result!.trades.some(({ exitReason }) => exitReason === "STOP_LOSS" || exitReason === "LIQUIDATION"),
      })),
  );

  const final = through >= end && !trialDay;
  const label = (verdict: string) => (final ? verdict : `progress only, never used to decide (would be ${verdict})`);
  printChecks("Idea A at double costs", weeklyJudged.checks, label(weeklyJudged.verdict));
  console.log(`  normal costs: ${pct(normalA.curve.at(-1)!.equity / normalA.capital - 1)}`);
  const skipped = doubleB.filter(({ skipped: wasSkipped }) => wasSkipped).length;
  printChecks("Idea B at double costs", listingJudged.checks, label(listingJudged.verdict));
  console.log(`  new contracts ${doubleB.length}, skipped while 20 were open ${skipped}, judged from those entered before ${day(judgedUntil)}`);

  const matches = trialDay
    ? null
    : {
        weekly: weekly ? await compareWithLive(weekly.id, through, normalA.accounts) : null,
        listing: listing ? await compareWithLive(listing.id, through, normalB) : null,
      };
  if (matches) {
    console.log("\nLive accounts");
    printMatch("Idea A", matches.weekly);
    printMatch("Idea B", matches.listing);
  }

  mkdirSync(FOLDER, { recursive: true });
  const file = `${FOLDER}${trialDay ? "trial" : "replay"}-${day(startsAt.getTime())}-to-${new Date(through).toISOString().slice(0, 13)}.json`;
  writeFileSync(
    file,
    JSON.stringify(
      {
        startsAt,
        through: new Date(through),
        final,
        choices,
        weekly: {
          ...weeklyJudged,
          curve: doubleA.curve,
          normalCurve: normalA.curve,
          trades: doubleA.accounts.flatMap(({ symbol, result }) => (result?.trades ?? []).map((trade) => ({ symbol, ...trade }))),
        },
        listing: { ...listingJudged, positions: doubleB.map(({ symbol, entry, skipped: wasSkipped, result }) => ({ symbol, entry: new Date(entry), skipped: wasSkipped, trades: result?.trades ?? [] })) },
        matches,
      },
      null,
      1,
    ),
  );
  console.log(`\nSaved ${file}`);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
