/**
 * What: Study 12, each coin's own 30-day trend held for a week, long or short, on the 20 most
 * traded Futures contracts chosen before each block (study 8's point-in-time list and history).
 * Why: Measurement 2 found 30-day time-series momentum positive in every year and coin, on five
 * coins that are large today. This tests it on coins chosen without hindsight, through the
 * trading engine with fees, slippage and every funding payment. Rules: docs/strategy-research.md.
 */
import { createWeeklyLongShortStrategy, rankTimeSeriesMomentum, type StudyPeriod, type StudySpec, type WeeklySides } from "@trafind/trading-core";
import { BLOCK_STARTS, loadCoin, readUniverse } from "../../backtesting/long-short-study.js";
import type { StrategyStudy } from "../../backtesting/study-runner.js";
import type { Market } from "../../backtesting/study-tools.js";

const DAY_MS = 86_400_000;
const BLOCK_END = "2026-12-10";

export const LOOKBACKS = { "Own trend 30 days, weekly": 30, "Own trend 21 days, weekly": 21, "Own trend 35 days, weekly": 35 } as const;
type Name = keyof typeof LOOKBACKS;

export const STUDY_12_SPEC: StudySpec = {
  id: "12",
  title: "Each coin's own 30-day trend, held a week, on point-in-time Futures coins",
  family: "MOMENTUM",
  kind: "EXPLORATORY",
  hypothesis:
    "A coin that rose over the last 30 days keeps rising the next week, and one that fell keeps falling, " +
    "on the 20 most traded Futures contracts of the time, enough to pay double costs and funding.",
  mechanism:
    "Slow reaction to news and flows that build over weeks; trend followers adding to moves. " +
    "Measurement 2 found it in every year on five coins large today, shrinking since 2020.",
  disproof:
    "No profit at double costs over 2021-01-01 to 2026-12-10, in the account or the signal-only run, " +
    "or a deflated Sharpe ratio below 0.95 over every registered candidate, or neighbours of the other sign.",
  parent: "M2",
  market: "USD_M_FUTURES",
  universe:
    "Study 8's list: the 20 USDT perpetuals with the highest 30-day volume before each of 8 blocks " +
    "(2021, 2022, 2023, 2024, then half-years to 2026-12-10), delisted contracts included, stablecoins and the like left out.",
  data: ["1h Futures candles", "funding events"],
  periods: { development: { start: "2021-01-01", end: BLOCK_END } },
  candidates: ["Own trend 30 days, weekly"],
  neighbours: ["Own trend 21 days, weekly", "Own trend 35 days, weekly"],
  sampleMin: 300,
  rules: {
    minNetDouble: 0,
    requireSignalOnlyProfit: true,
    minDeflatedSharpe: 0.95,
    maxHolmP: 0.05,
    maxNoProfitShare: 0.2,
    neighboursSameSign: true,
    profitWithoutBestFive: true,
  },
};

export interface Study12Market extends Market {
  sides: Record<Name, WeeklySides>;
}

const blockEnd = (block: number) => (block === 3 ? "2024-12-10" : (BLOCK_STARTS[block + 1] ?? BLOCK_END));

/** One group of accounts per block whose dates lie inside the period. */
export async function loadStudy12(period: StudyPeriod): Promise<Study12Market[][]> {
  const universe = readUniverse();
  const groups: Study12Market[][] = [];
  BLOCK_STARTS.forEach((first, block) => {
    if (first < period.start || blockEnd(block) > period.end) return;
    const start = Date.parse(first);
    const end = Date.parse(blockEnd(block));
    const coins = universe[first].map((symbol) => loadCoin(symbol, block));
    const daily = new Map(coins.map(({ symbol, daily: candles }) => [symbol, candles]));
    const sides = {} as Record<Name, WeeklySides>;
    for (const [name, lookback] of Object.entries(LOOKBACKS) as [Name, number][]) {
      // Only rankings from the block's eve on: an older one would belong to the previous block's coins.
      sides[name] = new Map([...rankTimeSeriesMomentum(daily, lookback)].filter(([time]) => time >= start - DAY_MS && time < end));
    }
    const markets = coins.flatMap((coin): Study12Market[] => {
      const candles = coin.hourly.filter(({ openTime }) => openTime.getTime() >= start && openTime.getTime() < end);
      if (candles.length < 2) return [];
      return [{ symbol: coin.symbol, candles, warmupCandles: 0, hourly: candles, fundingRates: coin.funding, rules: null, sides }];
    });
    groups.push(markets);
  });
  if (!groups.length) throw new Error(`No study 12 block lies inside ${period.start} to ${period.end}`);
  return groups;
}

export const STUDY_12: StrategyStudy<Study12Market> = {
  type: "strategy",
  spec: STUDY_12_SPEC,
  specFile: "apps/worker/src/research/studies/study-12.ts",
  load: loadStudy12,
  strategies: Object.fromEntries(
    Object.keys(LOOKBACKS).map((name) => [name, (market: Study12Market) => createWeeklyLongShortStrategy(market.symbol, market.sides[name as Name])]),
  ),
};
