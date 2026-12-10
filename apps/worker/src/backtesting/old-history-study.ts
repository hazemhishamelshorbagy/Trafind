/**
 * What: Runs study 3 of docs/strategy-research.md: EMA cross 20/100 on 2021 to 2024.
 * Why: These years had no part in choosing the strategy. The rules were fixed before
 * the run. History goes to a local folder, so the database stays as it is.
 *
 *   npx tsx src/backtesting/old-history-study.ts --download   only fetches and checks
 *   npx tsx src/backtesting/old-history-study.ts              once
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { findSymbolRules, prisma } from "@trafind/database";
import {
  aggregateCandles,
  createEmaCrossStrategy,
  emaCrossStrategy,
  isFundingTime,
  type BacktestConfig,
  type Candle,
  type Strategy,
} from "@trafind/trading-core";
import { getBinanceFundingRates } from "../clients/binance-funding.client.js";
import { getKlines } from "../clients/binance.client.js";
import {
  DOUBLE,
  DOUBLE_WITHOUT_LOCK,
  gains,
  getLosingShare,
  money,
  NORMAL,
  percent,
  runAll,
  SYMBOLS,
  toWeeklyProfits,
  type Market,
} from "./study-tools.js";

const HOUR_MS = 3_600_000;
const CACHE = fileURLToPath(new URL("../../.study-cache/", import.meta.url));
/** Starts early enough for 625 candles of 4h, and ends later to overlap the database. */
const DOWNLOAD = { start: Date.parse("2020-09-15T00:00:00Z"), end: Date.parse("2024-11-14T00:00:00Z") };
const BLOCKS = [
  { name: "2021", start: "2021-01-01", end: "2022-01-01" },
  { name: "2022", start: "2022-01-01", end: "2023-01-01" },
  { name: "2023", start: "2023-01-01", end: "2024-01-01" },
  { name: "2024", start: "2024-01-01", end: "2024-10-14" },
].map(({ name, start, end }) => ({ name, start: Date.parse(start), end: Date.parse(end) }));
const MAX_MISSING_HOURS = 24;
const MAX_MISSING_FUNDING = 3;

type Hour = [time: number, open: number, high: number, low: number, close: number, volume: number];
interface History {
  hours: Hour[];
  funding: [time: number, rate: number][];
}

const cacheFile = (symbol: string) => `${CACHE}${symbol}.json`;

async function download(symbol: string): Promise<void> {
  const hours: Hour[] = [];
  let cursor = DOWNLOAD.start;
  while (cursor < DOWNLOAD.end) {
    const page = await getKlines({
      symbol,
      interval: "1h",
      marketType: "USD_M_FUTURES",
      startTime: cursor,
      endTime: DOWNLOAD.end - 1,
    });
    if (page.length === 0) {
      break;
    }
    hours.push(...page.map((row): Hour => [row[0], +row[1], +row[2], +row[3], +row[4], +row[5]]));
    cursor = page[page.length - 1][0] + HOUR_MS;
    // The running worker shares the request limit.
    await wait(300);
  }
  const funding = await getBinanceFundingRates(symbol, new Date(DOWNLOAD.start), new Date(DOWNLOAD.end - 1));
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cacheFile(symbol), JSON.stringify({ hours, funding: [...funding] } satisfies History));
}

/** Fills what Binance does not have as the study's rules say, and refuses large gaps. */
function loadHistory(symbol: string) {
  const { hours, funding } = JSON.parse(readFileSync(cacheFile(symbol), "utf8")) as History;
  const byTime = new Map(hours.map((hour) => [hour[0], hour]));
  const fundingRates = new Map(funding);
  const candles: Candle[] = [];
  const missingHours: string[] = [];
  const missingFunding: string[] = [];

  for (let time = DOWNLOAD.start; time < DOWNLOAD.end; time += HOUR_MS) {
    const hour = byTime.get(time);
    const previous = candles.at(-1)?.close;
    if (!hour) {
      missingHours.push(new Date(time).toISOString());
      if (previous === undefined) {
        throw new Error(`${symbol} history starts with a gap`);
      }
    }
    const [, open, high, low, close, volume] = hour ?? [time, previous!, previous!, previous!, previous!, 0];
    candles.push({
      openTime: new Date(time),
      closeTime: new Date(time + HOUR_MS - 1),
      open,
      high,
      low,
      close,
      volume,
    });
    if (isFundingTime(new Date(time)) && !fundingRates.has(time)) {
      missingFunding.push(new Date(time).toISOString());
      fundingRates.set(time, 0);
    }
  }
  if (missingHours.length > MAX_MISSING_HOURS || missingFunding.length > MAX_MISSING_FUNDING) {
    throw new Error(`${symbol} misses ${missingHours.length} hours and ${missingFunding.length} funding events`);
  }
  return { candles, fundingRates, missingHours, missingFunding };
}

async function loadBlocks(): Promise<Market[][]> {
  const blocks: Market[][] = BLOCKS.map(() => []);
  for (const symbol of SYMBOLS) {
    const { candles, fundingRates } = loadHistory(symbol);
    const signalCandles = aggregateCandles(candles, "4h");
    const rules = await findSymbolRules(symbol, "USD_M_FUTURES");
    if (!rules) {
      throw new Error(`${symbol} has no stored order rules`);
    }
    BLOCKS.forEach(({ start, end }, index) => {
      const before = signalCandles.filter(({ openTime }) => openTime.getTime() < end);
      blocks[index].push({
        symbol,
        candles: before,
        warmupCandles: before.filter(({ openTime }) => openTime.getTime() < start).length,
        hourly: candles.filter(({ openTime }) => openTime.getTime() >= start && openTime.getTime() < end),
        fundingRates,
        rules,
      });
    });
  }
  return blocks;
}

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

function runBlocks(blocks: Market[][], strategy: Strategy, config: BacktestConfig) {
  const runs = blocks.map((markets) => runAll(markets, strategy, config));
  return {
    runs,
    profit: total(runs.map(({ profit }) => profit)),
    blocks: runs.map(({ profit }) => profit),
    coins: SYMBOLS.map((_, coin) => total(runs.map(({ coins }) => coins[coin]))),
    locked: total(runs.map(({ locked }) => locked)),
    trades: runs.flatMap(({ results }) => results.flatMap(({ trades }) => trades)),
  };
}

const coins = (values: number[]) =>
  SYMBOLS.map((symbol, index) => `${symbol.slice(0, 3)} ${money(values[index])}`).join("  ");

async function run() {
  const blocks = await loadBlocks();
  const double = runBlocks(blocks, emaCrossStrategy, DOUBLE);
  const normal = runBlocks(blocks, emaCrossStrategy, NORMAL);
  const unlocked = runBlocks(blocks, emaCrossStrategy, DOUBLE_WITHOUT_LOCK);
  const nearby = [createEmaCrossStrategy(15, 75), createEmaCrossStrategy(25, 125)].map((strategy) => ({
    name: strategy.name,
    profit: runBlocks(blocks, strategy, DOUBLE).profit,
  }));
  const losingShare = getLosingShare(double.runs.flatMap(({ equity }) => toWeeklyProfits(equity)));
  const rules = [
    double.profit > 0,
    gains(double.coins) >= 4,
    gains(double.blocks) >= 3,
    double.profit - Math.max(...double.blocks) > 0,
    double.locked <= 5,
    nearby.every(({ profit }) => profit > 0),
    losingShare <= 0.1,
  ];
  const verdict = rules.every(Boolean) ? "CONFIRMED" : rules[0] ? "UNCLEAR" : "REJECTED";
  const profits = double.trades.map(({ pnl }) => pnl).sort((left, right) => right - left);
  const side = (name: "LONG" | "SHORT") =>
    total(double.trades.filter((trade) => trade.side === name).map(({ pnl }) => pnl));

  console.log(`EMA cross 20/100 4h, 2021-01-01 to 2024-10-14: ${verdict}`);
  console.log(`  rules 1-7        ${rules.map((ok, index) => `${index + 1}:${ok ? "yes" : "NO"}`).join("  ")}`);
  console.log(`  profit           ${money(double.profit)} USDT, ${double.trades.length} trades (${gains(profits)} won), ${double.locked} of 20 locked`);
  console.log(`  coins            ${coins(double.coins)}`);
  BLOCKS.forEach(({ name }, index) => {
    const block = double.runs[index];
    const held = blocks[index].map(({ hourly }) => (hourly[hourly.length - 1].close / hourly[0].open - 1) * 100);
    console.log(`  ${name}             ${percent(block.returnPercent)}, drawdown ${percent(block.drawdownPercent)}, ${block.trades} trades, ${block.locked} locked | ${coins(block.coins)} | holding ${percent(total(held) / held.length)}`);
  });
  console.log(`  long/short/fund  ${money(side("LONG"))} / ${money(side("SHORT"))} / ${money(total(double.trades.map(({ funding }) => funding)))}`);
  console.log(`  neighbours       ${nearby.map(({ name, profit }) => `${name} ${money(profit)}`).join("  ")}`);
  console.log(`  resamples        ${percent(losingShare * 100)} without profit`);
  console.log(`  best five trades ${money(total(profits.slice(0, 5)))}`);
  console.log(`  without SOL      ${money(double.profit - double.coins[0])}`);
  console.log(`  normal costs     ${money(normal.profit)}, blocks ${normal.blocks.map(money).join("  ")}, ${normal.locked} locked`);
  console.log(`  without lock     ${money(unlocked.profit)}, blocks ${unlocked.blocks.map(money).join("  ")}, ${unlocked.trades.length} trades`);
}

try {
  if (process.argv[2] === "--download") {
    for (const symbol of SYMBOLS) {
      await download(symbol);
      const { candles, missingHours, missingFunding } = loadHistory(symbol);
      console.log(`${symbol}: ${candles.length} hours, missing`, { missingHours, missingFunding });
    }
  } else {
    await run();
  }
} finally {
  await prisma.$disconnect();
}
