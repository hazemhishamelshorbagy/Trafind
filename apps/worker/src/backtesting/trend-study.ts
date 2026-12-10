/**
 * What: Runs study 1 of docs/strategy-research.md on stored Futures history.
 * Why: The ideas, periods, and pass rules were fixed before the first run, and
 * keeping them in code makes the result repeatable. It only reads the database.
 *
 *   npx tsx src/backtesting/trend-study.ts                          development
 *   npx tsx src/backtesting/trend-study.ts --hidden "Breakout 20/10" 4h   once
 */
import { prisma } from "@trafind/database";
import { createBreakoutStrategy, createEmaCrossStrategy, type Strategy } from "@trafind/trading-core";
import {
  DOUBLE,
  DOUBLE_WITHOUT_LOCK,
  gains,
  HIDDEN,
  loadMarket,
  money,
  NORMAL,
  percent,
  runAll,
  SYMBOLS,
  type Market,
} from "./study-tools.js";

const INTERVALS = ["4h", "1d"] as const;
const DEVELOPMENT = { start: new Date("2024-10-14T00:00:00Z"), end: HIDDEN.start };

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

async function runDevelopment() {
  const passed: { name: string; score: number }[] = [];
  for (const interval of INTERVALS) {
    const markets: Market[] = [];
    for (const symbol of SYMBOLS) {
      markets.push(await loadMarket(symbol, interval, DEVELOPMENT));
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
    markets.push(await loadMarket(symbol, timeframe, HIDDEN));
  }
  const { equity: _equity, results: _results, ...double } = runAll(markets, idea.main, DOUBLE);
  console.log(`${name} ${interval}: ${double.profit > 0 && gains(double.coins) >= 3 ? "PASS" : "FAIL"}`);
  console.log(double);
}

try {
  const [mode, name = "", interval = ""] = process.argv.slice(2);
  await (mode === "--hidden" ? runHidden(name, interval) : runDevelopment());
} finally {
  await prisma.$disconnect();
}
