/**
 * What: Runs study 2 of docs/strategy-research.md: funding and open interest.
 * Why: The ideas, periods, and pass rules were fixed before the first run, and
 * keeping them in code makes the result repeatable. It only reads the database.
 *
 *   npx tsx src/backtesting/positioning-study.ts                          development
 *   npx tsx src/backtesting/positioning-study.ts --hidden "Funding fade" 4h   once
 */
import { findFundingRatesByTimeRange, findOpenInterestByTimeRange, prisma } from "@trafind/database";
import {
  calculatePositioning,
  createFlushReversalStrategy,
  createFundingFadeStrategy,
  createOpenInterestBreakoutStrategy,
  emaCrossStrategy,
  isFundingTime,
  type CandleIntervalName,
  type PositioningByTime,
  type PositioningSettings,
  type Strategy,
} from "@trafind/trading-core";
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

const INTERVALS = ["1h", "4h"] as const;
const DEVELOPMENT = { start: new Date("2024-12-21T00:00:00Z"), end: HIDDEN.start };
const HOUR_MS = 3_600_000;
/** The longest neighbour ranks 75 days of values that each look back 90 hours. */
const HISTORY_MS = 79 * 24 * HOUR_MS;
const WEEK_HOURS = 7 * 24;
const RESAMPLES = 10_000;

interface PositioningMarket extends Market {
  getPositioning(settings: PositioningSettings): PositioningByTime;
}

interface Variant {
  label: string;
  build(market: PositioningMarket): Strategy;
}

/** `periods` and `share` scale the main settings, for the neighbours. */
function createVariant(
  label: string,
  periods: number,
  share: number,
  build: (positioning: PositioningByTime, scale: (period: number) => number, share: number) => Strategy,
): Variant {
  const scale = (period: number) => Math.round(period * periods);
  const settings = { fundingHours: scale(72), changeHours: scale(24), rankHours: scale(60 * 24) };
  return { label, build: (market) => build(market.getPositioning(settings), scale, share) };
}

function createIdea(name: string, build: Parameters<typeof createVariant>[3]) {
  return {
    name,
    main: createVariant("main", 1, 1, build),
    neighbours: [
      createVariant("shorter", 0.75, 1, build),
      createVariant("longer", 1.25, 1, build),
      createVariant("stricter", 1, 0.75, build),
      createVariant("looser", 1, 1.25, build),
    ],
  };
}

const IDEAS = [
  createIdea("Funding fade", (positioning, scale, share) =>
    createFundingFadeStrategy(positioning, scale(20), 0.1 * share),
  ),
  createIdea("Open interest breakout", (positioning, scale, share) =>
    createOpenInterestBreakoutStrategy(positioning, scale(55), scale(20), 0.3 * share),
  ),
  createIdea("Flush reversal", (positioning, scale, share) =>
    createFlushReversalStrategy(positioning, scale(50), scale(24), 0.1 * share),
  ),
];

async function loadMarkets(interval: CandleIntervalName, period: { start: Date; end: Date }) {
  const markets: PositioningMarket[] = [];
  const start = new Date(period.start.getTime() - HISTORY_MS);
  for (const symbol of SYMBOLS) {
    const events = await findFundingRatesByTimeRange(symbol, start, period.end);
    const funding = new Map(events.map(({ fundingTime, fundingRate }) => [fundingTime.getTime(), Number(fundingRate)]));
    for (let time = start.getTime(); time < period.end.getTime(); time += HOUR_MS) {
      if (isFundingTime(new Date(time)) && !funding.has(time)) {
        throw new Error(`${symbol} has no funding rate at ${new Date(time).toISOString()}`);
      }
    }
    const rows = await findOpenInterestByTimeRange(symbol, start, period.end);
    const openInterest = new Map(rows.map((row) => [row.time.getTime(), Number(row.openInterest)]));

    const cache = new Map<string, PositioningByTime>();
    markets.push({
      ...(await loadMarket(symbol, interval, period)),
      getPositioning(settings) {
        const key = JSON.stringify(settings);
        const known = cache.get(key) ?? calculatePositioning(funding, openInterest, start, period.end, settings);
        cache.set(key, known);
        return known;
      },
    });
  }
  return markets;
}

/** Profit of each week; the last one may be shorter. */
function toWeeklyProfits(equity: number[]): number[] {
  const weeks: number[] = [];
  for (let hour = 0; hour < equity.length - 1; hour += WEEK_HOURS) {
    weeks.push(equity[Math.min(hour + WEEK_HOURS, equity.length - 1)] - equity[hour]);
  }
  return weeks;
}

/** Share of resampled histories without a profit. The seed is fixed, so it is repeatable. */
function getLosingShare(weeks: number[]): number {
  let seed = 20261210;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  let losing = 0;
  for (let sample = 0; sample < RESAMPLES; sample++) {
    let total = 0;
    for (let week = 0; week < weeks.length; week++) {
      total += weeks[Math.floor(random() * weeks.length)];
    }
    losing += total <= 0 ? 1 : 0;
  }
  return losing / RESAMPLES;
}

function getCorrelation(left: number[], right: number[]): number {
  const center = (values: number[]) => {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.map((value) => value - mean);
  };
  const [a, b] = [center(left), center(right)];
  const dot = (x: number[], y: number[]) => x.reduce((sum, value, index) => sum + value * y[index], 0);
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
}

async function runDevelopment() {
  const passed: { name: string; score: number }[] = [];
  const running = runAll(await loadMarkets("4h", DEVELOPMENT), emaCrossStrategy, DOUBLE);
  console.log(`For comparison, EMA cross 20/100 4h: ${percent(running.returnPercent)}`);

  for (const interval of INTERVALS) {
    const markets = await loadMarkets(interval, DEVELOPMENT);
    for (const { name: idea, main, neighbours } of IDEAS) {
      const double = runAll(markets, main.build, DOUBLE);
      const normal = runAll(markets, main.build, NORMAL);
      const unlocked = runAll(markets, main.build, DOUBLE_WITHOUT_LOCK);
      const nearby = neighbours.map(({ build }) => runAll(markets, build, DOUBLE));
      const weeks = toWeeklyProfits(double.equity);
      const losingShare = getLosingShare(weeks);
      const rules = [
        double.profit > 0,
        double.trades >= 100,
        gains(double.coins) >= 4,
        gains(double.blocks) >= 3,
        double.locked <= 1,
        nearby.every(({ profit }) => profit > 0),
        losingShare <= 0.1,
      ];
      const name = `${idea} ${interval}`;
      if (rules.every(Boolean)) {
        passed.push({ name, score: double.returnPercent / double.drawdownPercent });
      }
      console.log(`\n${name}: ${rules.every(Boolean) ? "PASS" : "FAIL"}`);
      console.log(`  rules 1-7        ${rules.map((ok, index) => `${index + 1}:${ok ? "yes" : "NO"}`).join("  ")}`);
      console.log(`  double costs     ${percent(double.returnPercent)}, drawdown ${percent(double.drawdownPercent)}, ${double.trades} trades, ${double.locked} locked`);
      console.log(`  coins            ${SYMBOLS.map((symbol, index) => `${symbol.slice(0, 3)} ${money(double.coins[index])}`).join("  ")}`);
      console.log(`  blocks           ${double.blocks.map(money).join("  ")}`);
      console.log(`  long/short/fund  ${money(double.longProfit)} / ${money(double.shortProfit)} / ${money(double.funding)}`);
      console.log(`  neighbours       ${nearby.map(({ returnPercent }, index) => `${neighbours[index].label} ${percent(returnPercent)}`).join("  ")}`);
      console.log(`  resamples        ${percent(losingShare * 100)} without profit`);
      console.log(`  normal costs     ${percent(normal.returnPercent)}, ${normal.trades} trades, ${normal.locked} locked`);
      console.log(`  without lock     ${percent(unlocked.returnPercent)}, drawdown ${percent(unlocked.drawdownPercent)}, ${unlocked.trades} trades, blocks ${unlocked.blocks.map(money).join("  ")}`);
      console.log(`  like EMA cross   ${getCorrelation(weeks, toWeeklyProfits(running.equity)).toFixed(2)}`);
    }
  }
  passed.sort((left, right) => right.score - left.score);
  console.log(`\nGoes to the hidden period: ${passed[0]?.name ?? "none"}`);
}

async function runHidden(name: string, interval: string) {
  const idea = IDEAS.find((candidate) => candidate.name === name);
  const timeframe = INTERVALS.find((value) => value === interval);
  if (!idea || !timeframe) {
    throw new Error('Use --hidden "<strategy name>" <1h|4h>');
  }
  const { equity, ...double } = runAll(await loadMarkets(timeframe, HIDDEN), idea.main.build, DOUBLE);
  console.log(`${name} ${interval}: ${double.profit > 0 && gains(double.coins) >= 3 ? "PASS" : "FAIL"}`);
  console.log({ ...double, losingShare: getLosingShare(toWeeklyProfits(equity)) });
}

try {
  const [mode, name = "", interval = ""] = process.argv.slice(2);
  await (mode === "--hidden" ? runHidden(name, interval) : runDevelopment());
} finally {
  await prisma.$disconnect();
}
