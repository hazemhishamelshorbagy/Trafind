/**
 * What: Runs study 6 of docs/strategy-research.md: five strategies over a long and a short term.
 * Why: The rules were fixed before the run. Each candidate is its own process, because they
 * are many and slow. History and results go to a local folder, not to the database.
 *
 *   npx tsx src/backtesting/five-strategies-study.ts download    data and gaps only
 *   npx tsx src/backtesting/five-strategies-study.ts regime      checks the market labels
 *   npx tsx src/backtesting/five-strategies-study.ts list        prints the candidates
 *   npx tsx src/backtesting/five-strategies-study.ts run <name>  once for each candidate
 *   npx tsx src/backtesting/five-strategies-study.ts report
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  aggregateCandles,
  BAND_FADE,
  calculateADX,
  calculateBuyAndHoldBenchmark,
  calculateMean,
  calculateVolatility,
  classifyRegime,
  createBandFadeStrategy,
  createHigherTrendLookup,
  createRegimeTrendStrategy,
  createRelativeMomentumStrategy,
  createRsiPullbackStrategy,
  createSqueezeStrategy,
  defaultBacktestConfig,
  rankByMomentum,
  REGIME_ADX_PERIOD,
  REGIME_TREND,
  RSI_PULLBACK,
  runBacktestEngine,
  SQUEEZE,
  TAKER_FEE_RATES,
  type BacktestConfig,
  type BacktestResult,
  type Candle,
  type ClosedTrade,
  type HigherTrendLookup,
  type Strategy,
  type SymbolRules,
} from "@trafind/trading-core";
import { fetchBinanceSymbolRules } from "../clients/binance-exchange-info.client.js";
import type { BinanceMarketType } from "../types/market.types.js";
import { downloadCandles, downloadFunding, loadHistoryCandles, loadHistoryFunding } from "./study-history.js";
import { gains, getLosingShare, SYMBOLS } from "./study-tools.js";

const DAY_MS = 86_400_000;
const CACHE = fileURLToPath(new URL("../../.study-cache/study-6/", import.meta.url));
const RANGE = { start: Date.parse("2020-09-15"), end: Date.parse("2026-12-10") };
const toBlocks = (dates: string[]) =>
  dates.slice(1).map((end, index) => ({ start: Date.parse(dates[index]), end: Date.parse(end) }));

export const PERIODS = {
  long: toBlocks(["2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01", "2024-12-10"]),
  short: toBlocks(["2024-12-10", "2025-06-10", "2025-12-10", "2026-06-10", "2026-12-10"]),
};
type PeriodName = keyof typeof PERIODS;
/** The ten most traded Futures contracts before each period. */
const RANKED_COINS: Record<PeriodName, { coins: string[]; range: typeof RANGE }> = {
  long: {
    coins: ["BTC", "ETH", "XRP", "LTC", "LINK", "BCH", "YFI", "SUSHI", "ADA", "XLM"],
    range: { start: Date.parse("2020-10-15"), end: Date.parse("2024-12-10") },
  },
  short: {
    coins: ["BTC", "ETH", "DOGE", "XRP", "SOL", "1000PEPE", "SUI", "ADA", "BNB", "WIF"],
    range: { start: Date.parse("2024-09-20"), end: RANGE.end },
  },
};
const MAX_MISSING_HOURS = 48;
const MAX_MISSING_FUNDING = 3;
const PORTFOLIO_LOSS_LIMIT = 0.15;
const EMERGENCY_STOP_ATR = 10;

type Market = BinanceMarketType;
type Interval = "15m" | "1h" | "4h";
const INTERVALS: Interval[] = ["15m", "1h", "4h"];

function costs(market: Market, times: 0 | 1 | 2): BacktestConfig {
  const config = {
    ...defaultBacktestConfig,
    feeRate: TAKER_FEE_RATES[market] * times,
    slippageRate: defaultBacktestConfig.slippageRate * times,
  };
  // Without costs the question is the signal alone, so the account limits are off too.
  return times === 0 ? { ...config, maxDailyLoss: 1, maxDrawdown: 1 } : config;
}

interface Coin {
  symbol: string;
  candles: Candle[];
  hourly: Candle[];
  funding: Map<number, number>;
  higher: HigherTrendLookup;
  squeezeTrend: HigherTrendLookup;
  rules: SymbolRules | null;
}
type Build = (coin: Coin, neighbour?: number) => Strategy;
interface Candidate {
  name: string;
  market: Market;
  interval: Interval;
  /** Without one it is strategy 3. */
  build?: Build;
  adjust?: (config: BacktestConfig) => BacktestConfig;
}

/** Neighbours 0 and 1 scale the periods; 2 and 3 move the limit. */
const scale = (neighbour: number | undefined) => (neighbour === 0 ? 0.75 : neighbour === 1 ? 1.25 : 1);
const limit = (neighbour: number | undefined, usual: number, low: number, high: number) =>
  neighbour === 2 ? low : neighbour === 3 ? high : usual;

const trend: Build = ({ higher }, n) =>
  createRegimeTrendStrategy(higher, {
    fast: Math.round(REGIME_TREND.fast * scale(n)),
    slow: Math.round(REGIME_TREND.slow * scale(n)),
    rsi: Math.round(REGIME_TREND.rsi * scale(n)),
    adxThreshold: limit(n, REGIME_TREND.adxThreshold, 20, 30),
  });
const fade =
  (turningCandles: 1 | 2): Build =>
  ({ higher }, n) =>
    createBandFadeStrategy(higher, {
      band: Math.round(BAND_FADE.band * scale(n)),
      macd: BAND_FADE.macd.map((period) => Math.round(period * scale(n))) as [number, number, number],
      adxThreshold: limit(n, BAND_FADE.adxThreshold, 20, 30),
      turningCandles,
    });
const squeeze: Build = ({ squeezeTrend }, n) =>
  createSqueezeStrategy(squeezeTrend, {
    band: Math.round(SQUEEZE.band * scale(n)),
    rank: Math.round(SQUEEZE.rank * scale(n)),
    adxThreshold: limit(n, SQUEEZE.adxThreshold, 20, 30),
  });
const pullback =
  (stopAtr: number): Build =>
  (_, n) =>
    createRsiPullbackStrategy({
      trend: Math.round(RSI_PULLBACK.trend * scale(n)),
      entry: limit(n, RSI_PULLBACK.entry, 4, 6),
      stopAtr,
    });

const CANDIDATES: Candidate[] = [
  ...([["1", trend], ["2", fade(2)], ["2b", fade(1)], ["4", squeeze]] as const).flatMap(([name, build]) =>
    (["SPOT", "USD_M_FUTURES"] as const).flatMap((market) =>
      INTERVALS.map((interval) => ({
        name: `${name}-${market === "SPOT" ? "spot" : "futures"}-${interval}`,
        market,
        interval,
        build,
      })),
    ),
  ),
  { name: "3-futures-4h", market: "USD_M_FUTURES", interval: "4h" },
  ...(["1h", "4h"] as const).flatMap((interval): Candidate[] => [
    { name: `5-spot-${interval}`, market: "SPOT", interval, build: pullback(RSI_PULLBACK.stopAtr) },
    {
      name: `5b-spot-${interval}`,
      market: "SPOT",
      interval,
      build: pullback(EMERGENCY_STOP_ATR),
      // Five times the stop distance and five times the risk keep the size.
      adjust: (config) => ({ ...config, riskPerTrade: 0.05, maxDailyLoss: 1 }),
    },
  ]),
];

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
const between = (candles: Candle[], start: number, end: number) =>
  candles.filter(({ openTime }) => openTime.getTime() >= start && openTime.getTime() < end);

function readRules(market: Market): Map<string, SymbolRules> {
  return new Map(JSON.parse(readFileSync(`${CACHE}rules-${market}.json`, "utf8")) as [string, SymbolRules][]);
}

function checkGaps(symbol: string, missingMs: number, missingFunding: number) {
  if (missingMs > MAX_MISSING_HOURS * 3_600_000 || missingFunding > MAX_MISSING_FUNDING) {
    throw new Error(`${symbol} misses ${missingMs / 3_600_000} hours and ${missingFunding} funding events`);
  }
}

function loadCoin(symbol: string, market: Market, interval: Interval): Coin {
  const { candles: quarters, missing } = loadHistoryCandles(symbol, market, "15m", RANGE);
  const hourly = aggregateCandles(quarters, "1h");
  const funding = market === "SPOT" ? { rates: new Map(), missing: [] } : loadHistoryFunding(symbol, RANGE, quarters);
  checkGaps(symbol, missing.length * 900_000, funding.missing.length);
  const fourHours = aggregateCandles(quarters, "4h");
  const higher = createHigherTrendLookup(fourHours);
  return {
    symbol,
    candles: interval === "15m" ? quarters : interval === "1h" ? hourly : fourHours,
    hourly,
    funding: funding.rates,
    higher,
    squeezeTrend: interval === "4h" ? createHigherTrendLookup(aggregateCandles(quarters, "1d")) : higher,
    rules: readRules(market).get(symbol) ?? null,
  };
}

function runCoin(coin: Coin, strategy: Strategy, candidate: Candidate, config: BacktestConfig, block: typeof RANGE) {
  const { candles, hourly, funding } = coin;
  const first = candles.findIndex(({ openTime }) => openTime.getTime() >= block.start);
  const warmupCandles = Math.min(first, strategy.lookbackCandles ?? strategy.minimumCandles);
  const used = between(candles.slice(first - warmupCandles), 0, block.end);
  return runBacktestEngine({
    candles: used,
    warmupCandles,
    strategy,
    config,
    rules: coin.rules,
    futures:
      candidate.market === "SPOT"
        ? undefined
        : {
            fundingRates: funding,
            executionCandles:
              candidate.interval === "4h" ? between(hourly, block.start, used[used.length - 1].closeTime.getTime()) : undefined,
          },
  });
}

/** Adds accounts up over time. One that ended early keeps its last value. */
function combine(results: BacktestResult[]): { time: number; equity: number }[] {
  const longest = results.reduce((best, result) => (result.equityCurve.length > best.equityCurve.length ? result : best));
  return longest.equityCurve.map(({ time }, index) => ({
    time: index === 0 ? time.getTime() : time.getTime() + 1,
    equity: total(results.map(({ equityCurve }) => equityCurve[Math.min(index, equityCurve.length - 1)].equity)),
  }));
}

function findDrawdown(curve: { equity: number }[]): number {
  let peak = curve[0].equity;
  return curve.reduce((worst, { equity }) => Math.max(worst, 1 - equity / (peak = Math.max(peak, equity))), 0);
}

const daily = (curve: { time: number; equity: number }[]) =>
  curve.filter(({ time }) => time % DAY_MS === 0).map(({ equity }) => equity);
const toReturns = (equity: number[]) => equity.slice(1).map((value, index) => value / equity[index] - 1);

function getSharpe(returns: number[]): number {
  const deviation = calculateVolatility(returns);
  return deviation === 0 ? 0 : (calculateMean(returns) / deviation) * Math.sqrt(365);
}

function toWeeks(days: number[]): number[] {
  const weeks: number[] = [];
  for (let day = 0; day < days.length - 1; day += 7) {
    weeks.push(days[Math.min(day + 7, days.length - 1)] - days[day]);
  }
  return weeks;
}

interface BlockRun {
  results: BacktestResult[];
  curve: { time: number; equity: number }[];
  stoppedFrom?: number;
}

function runRanked(candidate: Candidate, coins: Coin[], lookback: number, config: BacktestConfig, block: typeof RANGE): BlockRun {
  const sides = rankByMomentum(new Map(coins.map(({ symbol, candles }) => [symbol, candles])), lookback);
  const adjusted = { ...config, riskPerTrade: 0.01 * EMERGENCY_STOP_ATR, maxDailyLoss: 1, maxDrawdown: 1 };
  const run = (stoppedFrom?: number) => {
    const results = coins.map((coin) =>
      runCoin(coin, createRelativeMomentumStrategy(coin.symbol, sides, EMERGENCY_STOP_ATR, stoppedFrom), candidate, adjusted, block),
    );
    return { results, curve: combine(results), stoppedFrom };
  };
  const free = run();
  // Until the limit is reached both runs are the same, so the moment can be read from the first.
  let peak = 0;
  const stop = free.curve.find(({ equity }) => equity <= (peak = Math.max(peak, equity)) * (1 - PORTFOLIO_LOSS_LIMIT));
  return stop && config.feeRate > 0 ? run(stop.time - 1) : free;
}

function summarize(runs: BlockRun[], symbols: string[], withCurve: boolean) {
  const trades = runs.flatMap(({ results }) => results.flatMap((result) => result.trades));
  const won = trades.filter(({ pnl }) => pnl > 0).map(({ pnl }) => pnl);
  const lost = trades.filter(({ pnl }) => pnl <= 0).map(({ pnl }) => -pnl);
  const side = (name: ClosedTrade["side"]) => total(trades.filter((trade) => trade.side === name).map(({ pnl }) => pnl));
  const blocks = runs.map(({ curve }) => curve[curve.length - 1].equity - curve[0].equity);
  return {
    capital: runs[0].curve[0].equity,
    profit: total(blocks),
    blocks,
    drawdowns: runs.map(({ curve }) => findDrawdown(curve)),
    coins: symbols.map((_, coin) =>
      total(runs.map(({ results }) => results[coin].finalPortfolio.equity - defaultBacktestConfig.initialCapital)),
    ),
    locked: total(runs.map(({ results }) => results.filter(({ riskLockedAt }) => riskLockedAt).length)),
    stopped: runs.filter(({ stoppedFrom }) => stoppedFrom).length,
    trades: trades.length,
    winRate: trades.length ? won.length / trades.length : 0,
    payoff: won.length && lost.length ? calculateMean(won) / calculateMean(lost) : 0,
    hours: trades.length ? calculateMean(trades.map((t) => (t.exitTime.getTime() - t.entryTime.getTime()) / 3_600_000)) : 0,
    stops: trades.filter(({ exitReason }) => exitReason === "STOP_LOSS").length,
    long: side("LONG"),
    short: side("SHORT"),
    funding: total(trades.map(({ funding }) => funding)),
    bestFive: total([...won].sort((left, right) => right - left).slice(0, 5)),
    sharpe: getSharpe(runs.flatMap(({ curve }) => toReturns(daily(curve)))),
    losingShare: getLosingShare(runs.flatMap(({ curve }) => toWeeks(daily(curve)))),
    returns: withCurve ? runs.flatMap(({ curve }) => toReturns(curve.map(({ equity }) => equity))) : undefined,
    list: withCurve
      ? runs.flatMap(({ results }, block) =>
          results.flatMap((result, coin) => result.trades.map((trade) => ({ block, symbol: symbols[coin], ...trade }))),
        )
      : undefined,
  };
}
type Summary = ReturnType<typeof summarize>;

/** Equal amounts bought at each block's first open and sold at its last close, at double costs. */
function hold(coins: Coin[], market: Market, blocks: (typeof RANGE)[]) {
  const { initialCapital, feeRate, slippageRate } = costs(market, 2);
  const curves = blocks.map(({ start, end }) => {
    const accounts = coins.map(({ hourly }) => {
      const candles = aggregateCandles(between(hourly, start, end), "1d");
      const held = calculateBuyAndHoldBenchmark({ candles, initialCapital, feeRate, slippageRate });
      return [initialCapital, ...candles.slice(0, -1).map(({ close }) => close * held.quantity), held.finalEquity];
    });
    return accounts[0].map((_, day) => total(accounts.map((account) => account[Math.min(day, account.length - 1)])));
  });
  return {
    blocks: curves.map((curve) => curve[curve.length - 1] / curve[0] - 1),
    sharpe: getSharpe(curves.flatMap(toReturns)),
  };
}

interface Output {
  name: string;
  periods: Record<PeriodName, { double: Summary; normal: Summary; free: Summary; holding: ReturnType<typeof hold> }>;
  neighbours: number[] | null;
}

function runCandidate(candidate: Candidate): Output {
  const { market, interval, build, adjust = (config) => config } = candidate;
  const fixed = build ? SYMBOLS.map((symbol) => loadCoin(symbol, market, interval)) : null;
  const coinsOf = (period: PeriodName) => fixed ?? loadRankedCoins(period);
  const run = (coins: Coin[], period: PeriodName, times: 0 | 1 | 2, neighbour?: number) =>
    summarize(
      PERIODS[period].map((block) => {
        if (!build) {
          return runRanked(candidate, coins, Math.round(20 * scale(neighbour)), costs(market, times), block);
        }
        const config = adjust(costs(market, times));
        const results = coins.map((coin) => runCoin(coin, build(coin, neighbour), candidate, config, block));
        return { results, curve: combine(results) };
      }),
      coins.map(({ symbol }) => symbol),
      neighbour === undefined,
    );
  const runPeriod = (period: PeriodName) => {
    const coins = coinsOf(period);
    return {
      double: run(coins, period, 2),
      normal: run(coins, period, 1),
      free: run(coins, period, 0),
      holding: hold(coins, market, PERIODS[period]),
    };
  };
  const periods = { long: runPeriod("long"), short: runPeriod("short") };
  const neighbours =
    periods.long.double.profit > 0
      ? (build ? [0, 1, 2, 3] : [0, 1]).map((neighbour) => run(coinsOf("long"), "long", 2, neighbour).profit)
      : null;
  return { name: candidate.name, periods, neighbours };
}

function loadRankedCoins(period: PeriodName): Coin[] {
  const { coins, range } = RANKED_COINS[period];
  const rules = readRules("USD_M_FUTURES");
  const none = () => null;
  return coins.map((name) => {
    const symbol = `${name}USDT`;
    const { candles: hourly, missing } = loadHistoryCandles(symbol, "USD_M_FUTURES", "1h", range);
    const funding = loadHistoryFunding(symbol, range, hourly);
    checkGaps(symbol, missing.length * 3_600_000, funding.missing.length);
    return {
      symbol,
      candles: aggregateCandles(hourly, "4h"),
      hourly,
      funding: funding.rates,
      higher: none,
      squeezeTrend: none,
      rules: rules.get(symbol) ?? null,
    };
  });
}

/** Does the label say something about the next 20 candles? */
function checkRegime() {
  const ahead = 20;
  for (const interval of INTERVALS) {
    const coins = SYMBOLS.map((symbol) => loadCoin(symbol, "USD_M_FUTURES", interval));
    for (const period of ["long", "short"] as const) {
      const start = PERIODS[period][0].start;
      const end = PERIODS[period][3].end;
      const found = { TRENDING_UP: [0, 0, 0], TRENDING_DOWN: [0, 0, 0], RANGING: [0, 0, 0] };
      for (const { candles, higher } of coins) {
        for (let index = 200; index + ahead < candles.length; index++) {
          const time = candles[index].openTime.getTime();
          const slope = time >= start && time < end ? higher(candles[index].closeTime) : null;
          if (!slope || candles[index + ahead].openTime.getTime() >= end) {
            continue;
          }
          const adx = calculateADX(candles.slice(index - 199, index + 1), REGIME_ADX_PERIOD).at(-1)!;
          let path = 0;
          for (let next = index + 1; next <= index + ahead; next++) {
            path += Math.abs(candles[next].close - candles[next - 1].close);
          }
          const move = candles[index + ahead].close - candles[index].close;
          const row = found[classifyRegime(adx, slope.slope)];
          row[0]++;
          row[1] += path === 0 ? 0 : Math.abs(move) / path;
          row[2] += move / candles[index].close;
        }
      }
      const all = total(Object.values(found).map(([count]) => count));
      console.log(
        interval.padEnd(4),
        period.padEnd(6),
        Object.entries(found)
          .map(([name, [count, straight, move]]) =>
            `${name} ${((100 * count) / all).toFixed(0)}% straight ${(straight / count).toFixed(3)} move ${((100 * move) / count).toFixed(3)}%`)
          .join(" | "),
      );
    }
  }
}

async function download() {
  mkdirSync(CACHE, { recursive: true });
  const ranked = [...new Set(Object.values(RANKED_COINS).flatMap(({ coins }) => coins.map((coin) => `${coin}USDT`)))];
  for (const market of ["SPOT", "USD_M_FUTURES"] as const) {
    for (const symbol of SYMBOLS) {
      await downloadCandles(symbol, market, "15m", RANGE);
      const { candles, missing } = loadHistoryCandles(symbol, market, "15m", RANGE);
      console.log(symbol, market, candles.length, "candles, missing hours", missing.length / 4);
    }
    if (!existsSync(`${CACHE}rules-${market}.json`)) {
      const wanted = [...new Set(market === "SPOT" ? SYMBOLS : [...SYMBOLS, ...ranked])];
      writeFileSync(`${CACHE}rules-${market}.json`, JSON.stringify([...(await fetchRules(wanted, market))]));
    }
  }
  for (const symbol of SYMBOLS) {
    await downloadFunding(symbol, RANGE);
    const { candles } = loadHistoryCandles(symbol, "USD_M_FUTURES", "15m", RANGE);
    console.log(symbol, "missing funding events", loadHistoryFunding(symbol, RANGE, candles).missing.length);
  }
  for (const { coins, range } of Object.values(RANKED_COINS)) {
    for (const coin of coins) {
      await downloadCandles(`${coin}USDT`, "USD_M_FUTURES", "1h", range);
      await downloadFunding(`${coin}USDT`, range);
      const { candles, missing } = loadHistoryCandles(`${coin}USDT`, "USD_M_FUTURES", "1h", range);
      const funding = loadHistoryFunding(`${coin}USDT`, range, candles);
      console.log(coin, candles.length, "hours until", candles.at(-1)?.closeTime.toISOString(), "missing", missing.length, funding.missing.length);
    }
  }
}

async function fetchRules(symbols: string[], market: Market) {
  const rules = new Map<string, SymbolRules>();
  for (const symbol of symbols) {
    try {
      const found = await fetchBinanceSymbolRules(symbol, market);
      rules.set(symbol, {
        tickSize: Number(found.tickSize),
        stepSize: Number(found.stepSize),
        minQuantity: Number(found.minQuantity),
        maxQuantity: Number(found.maxQuantity),
        minNotional: Number(found.minNotional),
      });
    } catch (error) {
      console.log(symbol, market, "has no order rules:", String(error));
    }
  }
  return rules;
}

function report() {
  const line = ({ capital, profit, trades, winRate, payoff, hours, sharpe, locked, stopped, losingShare, coins, blocks }: Summary) =>
    `${((100 * profit) / capital).toFixed(1).padStart(7)}% ${String(trades).padStart(5)} tr  win ${(100 * winRate).toFixed(0)}% x${payoff.toFixed(2)} ${hours.toFixed(1)}h  Sh ${sharpe.toFixed(2)}  lock ${locked}/${stopped}  lose ${(100 * losingShare).toFixed(1)}%  coins ${gains(coins)}  blocks ${blocks.map((b) => ((100 * b) / capital).toFixed(1)).join(" ")}`;
  for (const { name } of CANDIDATES) {
    const file = `${CACHE}result-${name}.json`;
    if (!existsSync(file)) {
      console.log(name, "has not been run");
      continue;
    }
    const { periods, neighbours } = JSON.parse(readFileSync(file, "utf8")) as Output;
    const { double: long } = periods.long;
    const { double: short } = periods.short;
    const ranked = name.startsWith("3");
    const rules = [
      long.profit > 0,
      long.trades >= 100,
      ranked || gains(long.coins) >= 4,
      gains(long.blocks) >= 3,
      neighbours !== null && neighbours.every((profit) => profit > 0),
      long.losingShare <= 0.01,
      long.sharpe > periods.long.holding.sharpe,
      short.profit > 0,
      ranked || gains(short.coins) >= 3,
      short.losingShare <= 0.2,
    ];
    const verdict = rules.every(Boolean) ? "PASSED" : rules[0] && rules[7] ? "UNCLEAR" : "REJECTED";
    console.log(`\n${name}: ${verdict}, fails ${rules.flatMap((ok, index) => (ok ? [] : [index + 1])).join(" ") || "nothing"}`);
    for (const period of ["long", "short"] as const) {
      const { double, normal, free, holding } = periods[period];
      console.log(`  ${period} double ${line(double)}`);
      console.log(`  ${period} normal ${line(normal)}`);
      console.log(`  ${period} free   ${line(free)}`);
      console.log(`  ${period} long ${double.long.toFixed(0)} short ${double.short.toFixed(0)} funding ${double.funding.toFixed(0)} best five ${double.bestFive.toFixed(0)} drawdown ${(100 * Math.max(...double.drawdowns)).toFixed(1)}% | holding ${holding.blocks.map((b) => (100 * b).toFixed(0)).join(" ")}% Sh ${holding.sharpe.toFixed(2)}`);
    }
    if (neighbours) {
      console.log(`  neighbours ${neighbours.map((profit) => profit.toFixed(0)).join(" ")}`);
    }
  }
}

const [command, name] = process.argv.slice(2);
if (command === "download") {
  await download();
} else if (command === "regime") {
  checkRegime();
} else if (command === "list") {
  console.log(CANDIDATES.map((candidate) => candidate.name).join("\n"));
} else if (command === "run") {
  const candidate = CANDIDATES.find((entry) => entry.name === name);
  if (!candidate) {
    throw new Error(`Unknown candidate: ${name}`);
  }
  writeFileSync(`${CACHE}result-${name}.json`, JSON.stringify(runCandidate(candidate)));
  console.log(name, "done");
} else if (command === "report") {
  report();
} else {
  throw new Error("Use download, regime, list, run <name>, or report");
}
