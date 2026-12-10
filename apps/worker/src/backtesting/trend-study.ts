/**
 * What: Runs study 1 of docs/strategy-research.md on stored Futures history.
 * Why: The ideas, periods, and pass rules were fixed before the first run, and
 * keeping them in code makes the result repeatable. It only reads the database.
 *
 *   npx tsx src/backtesting/trend-study.ts                          development
 *   npx tsx src/backtesting/trend-study.ts --hidden "Breakout 20/10" 4h   once
 */
import {
  findCandlesByTimeRange,
  findFundingRatesByTimeRange,
  findSymbolRules,
  prisma,
} from "@trafind/database";
import {
  createBreakoutStrategy,
  createEmaCrossStrategy,
  defaultBacktestConfig,
  intervalDurationMs,
  isFundingTime,
  runBacktestEngine,
  TAKER_FEE_RATES,
  toStoredInterval,
  type BacktestConfig,
  type BacktestResult,
  type Candle,
  type CandleIntervalName,
  type Strategy,
} from "@trafind/trading-core";

const SYMBOLS = ["SOLUSDT", "BTCUSDT", "ETHUSDT", "BNBUSDT", "XRPUSDT"];
const INTERVALS = ["4h", "1d"] as const;
const DEVELOPMENT = { start: new Date("2024-10-14T00:00:00Z"), end: new Date("2026-06-10T00:00:00Z") };
const HIDDEN = { start: DEVELOPMENT.end, end: new Date("2026-12-10T00:00:00Z") };
const BLOCKS = 4;
const HOUR_MS = intervalDurationMs("1h");

/** Each idea with its shorter and longer neighbour. */
const IDEAS: { main: Strategy; neighbours: Strategy[] }[] = [
  {
    main: createBreakoutStrategy(20, 10),
    neighbours: [createBreakoutStrategy(15, 8), createBreakoutStrategy(25, 12)],
  },
  {
    main: createBreakoutStrategy(55, 20),
    neighbours: [createBreakoutStrategy(41, 15), createBreakoutStrategy(69, 25)],
  },
  {
    main: createEmaCrossStrategy(20, 100),
    neighbours: [createEmaCrossStrategy(15, 75), createEmaCrossStrategy(25, 125)],
  },
];

const NORMAL: BacktestConfig = {
  ...defaultBacktestConfig,
  feeRate: TAKER_FEE_RATES.USD_M_FUTURES,
  slippageRate: 0.0005,
};
const DOUBLE: BacktestConfig = {
  ...NORMAL,
  feeRate: NORMAL.feeRate * 2,
  slippageRate: NORMAL.slippageRate * 2,
};
/** Shows whether the lock or the signal decided a result. */
const DOUBLE_WITHOUT_LOCK: BacktestConfig = { ...DOUBLE, maxDrawdown: 1 };

interface Market {
  symbol: string;
  candles: Candle[];
  warmupCandles: number;
  hourly: Candle[];
  fundingRates: Map<number, number>;
  rules: Awaited<ReturnType<typeof findSymbolRules>>;
}

async function loadCandles(symbol: string, interval: CandleIntervalName, start: Date, end: Date) {
  const rows = await findCandlesByTimeRange(symbol, toStoredInterval(interval), start, end, "USD_M_FUTURES");
  return rows.map((row): Candle => ({
    openTime: row.openTime,
    closeTime: row.closeTime,
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: Number(row.volume),
  }));
}

function requireComplete(candles: Candle[], start: Date, end: Date, ms: number, label: string) {
  const expected = (end.getTime() - start.getTime()) / ms;
  if (
    candles.length !== expected ||
    candles.some(({ openTime }, index) => openTime.getTime() !== start.getTime() + index * ms)
  ) {
    throw new Error(`${label} has ${candles.length} of ${expected} candles, or a misplaced one`);
  }
}

async function loadMarket(symbol: string, interval: CandleIntervalName, start: Date, end: Date): Promise<Market> {
  const ms = intervalDurationMs(interval);
  const loaded = await loadCandles(symbol, interval, new Date(start.getTime() - 1000 * ms), end);
  const tested = loaded.filter(({ openTime }) => openTime >= start);
  requireComplete(tested, start, end, ms, `${symbol} ${interval}`);

  const earlier = loaded.filter(({ openTime }) => openTime < start);
  let warmupCandles = 0;
  while (earlier.at(-1 - warmupCandles)?.openTime.getTime() === start.getTime() - (warmupCandles + 1) * ms) {
    warmupCandles++;
  }

  const hourly = await loadCandles(symbol, "1h", start, end);
  requireComplete(hourly, start, end, HOUR_MS, `${symbol} 1h`);

  const events = await findFundingRatesByTimeRange(symbol, start, end);
  const fundingRates = new Map(
    events.map(({ fundingTime, fundingRate }) => [fundingTime.getTime(), Number(fundingRate)]),
  );
  const missing = hourly.find(({ openTime }) => isFundingTime(openTime) && !fundingRates.has(openTime.getTime()));
  if (missing) {
    throw new Error(`${symbol} has no funding rate at ${missing.openTime.toISOString()}`);
  }

  return {
    symbol,
    candles: loaded.slice(loaded.length - tested.length - warmupCandles),
    warmupCandles,
    hourly,
    fundingRates,
    rules: await findSymbolRules(symbol, "USD_M_FUTURES"),
  };
}

function runAll(markets: Market[], strategy: Strategy, config: BacktestConfig) {
  const results = markets.map((market) =>
    runBacktestEngine({
      candles: market.candles,
      warmupCandles: market.warmupCandles,
      strategy,
      config,
      rules: market.rules,
      futures: { fundingRates: market.fundingRates, executionCandles: market.hourly },
    }),
  );
  return summarize(results, config.initialCapital);
}

function summarize(results: BacktestResult[], initialCapital: number) {
  const combined = results[0].equityCurve.map((_, index) =>
    results.reduce((sum, { equityCurve }) => sum + equityCurve[index].equity, 0),
  );
  let peak = combined[0];
  let drawdown = 0;
  for (const equity of combined) {
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, 1 - equity / peak);
  }
  const at = (block: number) => combined[Math.round((block * (combined.length - 1)) / BLOCKS)];
  const sum = (pick: (result: BacktestResult) => number) =>
    results.reduce((total, result) => total + pick(result), 0);
  return {
    profit: combined[combined.length - 1] - combined[0],
    returnPercent: (combined[combined.length - 1] / combined[0] - 1) * 100,
    drawdownPercent: drawdown * 100,
    trades: sum(({ trades }) => trades.length),
    coins: results.map(({ finalPortfolio }) => finalPortfolio.equity - initialCapital),
    blocks: Array.from({ length: BLOCKS }, (_, block) => at(block + 1) - at(block)),
    locked: results.filter(({ riskLockedAt }) => riskLockedAt !== null).length,
    longProfit: sum(({ sides }) => sides.long.pnl),
    shortProfit: sum(({ sides }) => sides.short.pnl),
    funding: sum(({ sides }) => sides.long.funding + sides.short.funding),
  };
}

const gains = (values: number[]) => values.filter((value) => value > 0).length;
const money = (value: number) => value.toFixed(1);
const percent = (value: number) => `${value.toFixed(1)}%`;

async function runDevelopment() {
  const passed: { name: string; score: number }[] = [];
  for (const interval of INTERVALS) {
    const markets: Market[] = [];
    for (const symbol of SYMBOLS) {
      markets.push(await loadMarket(symbol, interval, DEVELOPMENT.start, DEVELOPMENT.end));
    }
    for (const { main, neighbours } of IDEAS) {
      const double = runAll(markets, main, DOUBLE);
      const normal = runAll(markets, main, NORMAL);
      const unlocked = runAll(markets, main, DOUBLE_WITHOUT_LOCK);
      const nearby = neighbours.map((strategy) => runAll(markets, strategy, DOUBLE));
      const rules = [
        double.profit > 0,
        double.trades >= 100,
        gains(double.coins) >= 4,
        gains(double.blocks) >= 3,
        double.locked <= 1,
        nearby.every(({ profit }) => profit > 0),
      ];
      const name = `${main.name} ${interval}`;
      if (rules.every(Boolean)) {
        passed.push({ name, score: double.returnPercent / double.drawdownPercent });
      }
      console.log(`\n${name}: ${rules.every(Boolean) ? "PASS" : "FAIL"}`);
      console.log(`  rules 1-6        ${rules.map((ok, index) => `${index + 1}:${ok ? "yes" : "NO"}`).join("  ")}`);
      console.log(`  double costs     ${percent(double.returnPercent)}, drawdown ${percent(double.drawdownPercent)}, ${double.trades} trades, ${double.locked} locked`);
      console.log(`  coins            ${SYMBOLS.map((symbol, index) => `${symbol.slice(0, 3)} ${money(double.coins[index])}`).join("  ")}`);
      console.log(`  blocks           ${double.blocks.map(money).join("  ")}`);
      console.log(`  long/short/fund  ${money(double.longProfit)} / ${money(double.shortProfit)} / ${money(double.funding)}`);
      console.log(`  neighbours       ${nearby.map(({ returnPercent }, index) => `${neighbours[index].name} ${percent(returnPercent)}`).join("  ")}`);
      console.log(`  normal costs     ${percent(normal.returnPercent)}, ${normal.trades} trades, ${normal.locked} locked`);
      console.log(`  without lock     ${percent(unlocked.returnPercent)}, drawdown ${percent(unlocked.drawdownPercent)}, ${unlocked.trades} trades, blocks ${unlocked.blocks.map(money).join("  ")}`);
    }
  }
  passed.sort((left, right) => right.score - left.score);
  console.log(`\nGoes to the hidden period: ${passed[0]?.name ?? "none"}`);
}

async function runHidden(name: string, interval: string) {
  const idea = IDEAS.find(({ main }) => main.name === name);
  const timeframe = INTERVALS.find((value) => value === interval);
  if (!idea || !timeframe) {
    throw new Error('Use --hidden "<strategy name>" <4h|1d>');
  }
  const markets: Market[] = [];
  for (const symbol of SYMBOLS) {
    markets.push(await loadMarket(symbol, timeframe, HIDDEN.start, HIDDEN.end));
  }
  const double = runAll(markets, idea.main, DOUBLE);
  console.log(`${name} ${interval}: ${double.profit > 0 && gains(double.coins) >= 3 ? "PASS" : "FAIL"}`);
  console.log(double);
}

try {
  const [mode, name = "", interval = ""] = process.argv.slice(2);
  await (mode === "--hidden" ? runHidden(name, interval) : runDevelopment());
} finally {
  await prisma.$disconnect();
}
