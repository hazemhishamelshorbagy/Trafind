/**
 * What: Runs study 4 of docs/strategy-research.md: a long-only trend ensemble on 20 coins.
 * Why: The rules were fixed before the run. History goes to a local folder, so the
 * database stays as it is.
 *
 *   npx tsx src/backtesting/trend-ensemble-study.ts check      before the test period only
 *   npx tsx src/backtesting/trend-ensemble-study.ts download   the test period, gaps only
 *   npx tsx src/backtesting/trend-ensemble-study.ts run        once
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  calculateBuyAndHoldBenchmark,
  calculateMean,
  calculateVolatility,
  createTrendEnsembleStrategy,
  defaultBacktestConfig,
  runBacktestEngine,
  TREND_ENSEMBLE_WINDOWS,
  type BacktestConfig,
  type Candle,
  type SymbolRules,
} from "@trafind/trading-core";
import { fetchBinanceSymbolRules } from "../clients/binance-exchange-info.client.js";
import { getKlines } from "../clients/binance.client.js";
import { gains, getLosingShare, money, percent } from "./study-tools.js";

const DAY_MS = 86_400_000;
const CACHE = fileURLToPath(new URL("../../.study-cache/trend-ensemble/", import.meta.url));
const START = Date.parse("2025-03-20T00:00:00Z");
const END = Date.parse("2026-12-10T00:00:00Z");
const DAYS = (END - START) / DAY_MS;
const BLOCKS = 5;
const MAX_MISSING_DAYS = 3;
const COINS = [
  "DOGE", "SUI", "PEPE", "ADA", "LTC", "TRX", "LINK", "HBAR", "WIF", "AVAX",
  "RUNE", "AAVE", "NEAR", "APT", "WLD", "OM", "DOT", "SEI", "UNI", "CAKE",
];
const PAPER_SHARPE = { AAVE: 0.43, AVAX: 1.49, DOT: 0.6, NEAR: 1.02, PEPE: 1.48, UNI: 0.33 };
const SHORTER = [4, 8, 15, 23, 45, 68, 113, 188, 270];
const LONGER = [6, 13, 25, 38, 75, 113, 188, 313, 450];

/** Spot costs. The paper controls risk by position size, so the account limits are off. */
const NORMAL: BacktestConfig = { ...defaultBacktestConfig, maxDailyLoss: 1, maxDrawdown: 1 };
const DOUBLE: BacktestConfig = {
  ...NORMAL,
  feeRate: NORMAL.feeRate * 2,
  slippageRate: NORMAL.slippageRate * 2,
};
const DOUBLE_WITH_LIMITS: BacktestConfig = {
  ...DOUBLE,
  maxDailyLoss: defaultBacktestConfig.maxDailyLoss,
  maxDrawdown: defaultBacktestConfig.maxDrawdown,
};

type Day = [time: number, open: number, high: number, low: number, close: number, volume: number];
interface Coin {
  name: string;
  candles: Candle[];
  rules: SymbolRules | null;
}

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

async function fetchDays(coin: string, start: number, end: number): Promise<Day[]> {
  const days: Day[] = [];
  let cursor = start;
  while (cursor < end) {
    const page = await getKlines({ symbol: `${coin}USDT`, interval: "1d", startTime: cursor, endTime: end - 1 });
    days.push(...page.map((row): Day => [row[0], +row[1], +row[2], +row[3], +row[4], +row[5]]));
    if (page.length < 1000) {
      break;
    }
    cursor = page[page.length - 1][0] + DAY_MS;
    // The running worker shares the request limit.
    await wait(300);
  }
  return days;
}

async function loadDays(coin: string, part: "before" | "test"): Promise<Day[]> {
  const file = `${CACHE}${coin}-${part}.json`;
  if (!existsSync(file)) {
    mkdirSync(CACHE, { recursive: true });
    const days = await (part === "before" ? fetchDays(coin, 0, START) : fetchDays(coin, START, END));
    writeFileSync(file, JSON.stringify(days));
  }
  return JSON.parse(readFileSync(file, "utf8")) as Day[];
}

/** Repeats the previous close on missing days, and refuses more than a few. */
function toCandles(coin: string, days: Day[]): Candle[] {
  const candles: Candle[] = [];
  let missing = 0;
  for (const [time, open, high, low, close, volume] of days) {
    const add = (day: Omit<Candle, "openTime" | "closeTime">, at: number) =>
      candles.push({ openTime: new Date(at), closeTime: new Date(at + DAY_MS - 1), ...day });
    let next = candles.length > 0 ? candles[candles.length - 1].openTime.getTime() + DAY_MS : time;
    for (; next < time; next += DAY_MS) {
      const last = candles[candles.length - 1].close;
      add({ open: last, high: last, low: last, close: last, volume: 0 }, next);
      missing++;
    }
    add({ open, high, low, close, volume }, time);
  }
  if (missing > MAX_MISSING_DAYS) {
    throw new Error(`${coin} misses ${missing} days`);
  }
  return candles;
}

const toReturns = (equity: number[]) => equity.slice(1).map((value, index) => value / equity[index] - 1);

function getSharpe(equity: number[]): number {
  const returns = toReturns(equity);
  const deviation = calculateVolatility(returns);
  return deviation === 0 ? 0 : (calculateMean(returns) / deviation) * Math.sqrt(365);
}

function getDrawdown(equity: number[]): number {
  let peak = equity[0];
  return Math.max(...equity.map((value) => 1 - value / (peak = Math.max(peak, value)))) * 100;
}

/** Repeats the last value when a pair stopped trading before the end. */
const fill = (equity: number[]) =>
  Array.from({ length: DAYS + 1 }, (_, day) => equity[Math.min(day, equity.length - 1)]);

const combine = (curves: number[][]) => curves[0].map((_, day) => total(curves.map((curve) => curve[day])));

/** The equity at the start and after every day of the test period. */
function runCoin({ candles, rules }: Coin, windows: readonly number[], config: BacktestConfig) {
  // The last day before the period gives the first decision, which fills on its first open.
  const warmupCandles = candles.findIndex(({ openTime }) => openTime.getTime() === START) - 1;
  const result = runBacktestEngine({
    candles,
    strategy: createTrendEnsembleStrategy(windows),
    config,
    warmupCandles,
    rules,
  });
  return { ...result, equity: fill(result.equityCurve.slice(1).map(({ equity }) => equity)) };
}

function runAll(coins: Coin[], windows: readonly number[], config: BacktestConfig) {
  const results = coins.map((coin) => runCoin(coin, windows, config));
  const equity = combine(results.map((result) => result.equity));
  const at = (block: number) => equity[(block * DAYS) / BLOCKS];
  return {
    results,
    equity,
    profit: equity[DAYS] - equity[0],
    coins: results.map((result) => result.equity[DAYS] - config.initialCapital),
    blocks: Array.from({ length: BLOCKS }, (_, block) => at(block + 1) - at(block)),
  };
}

/** Equal amounts bought at the first open, and sold at the last close. */
function hold(coins: Coin[], config: BacktestConfig) {
  const curves = coins.map(({ candles }) => {
    const tested = candles.filter(({ openTime }) => openTime.getTime() >= START);
    const { feeRate, slippageRate, initialCapital } = config;
    const { quantity, finalEquity } = calculateBuyAndHoldBenchmark({
      candles: tested,
      initialCapital,
      feeRate,
      slippageRate,
    });
    const equity = [initialCapital, ...tested.map(({ close }) => quantity * close)];
    equity[equity.length - 1] = finalEquity;
    return fill(equity);
  });
  return { equity: combine(curves), coins: curves.map((curve) => curve[DAYS] / curve[0] - 1) };
}

async function check() {
  const differences: number[] = [];
  for (const [coin, published] of Object.entries(PAPER_SHARPE)) {
    const { equityCurve, performance } = runBacktestEngine({
      candles: toCandles(coin, await loadDays(coin, "before")),
      strategy: createTrendEnsembleStrategy(),
      config: { ...NORMAL, feeRate: 0.001, slippageRate: 0 },
    });
    const equity = equityCurve.map((point) => point.equity);
    const sharpe = getSharpe(equity);
    const years = (equity.length - 1) / 365;
    differences.push(Math.abs(sharpe - published));
    console.log(
      `${coin.padEnd(5)} Sharpe ${sharpe.toFixed(2)}, paper ${published.toFixed(2)} | ` +
        `${percent(((1 + performance.totalReturn / 100) ** (1 / years) - 1) * 100)} a year, ` +
        `volatility ${percent(calculateVolatility(toReturns(equity)) * Math.sqrt(365) * 100)}, ` +
        `drawdown ${percent(getDrawdown(equity))}`,
    );
  }
  const average = calculateMean(differences);
  console.log(`Average difference ${average.toFixed(2)}: ${average <= 0.25 ? "OK" : "TOO LARGE"}`);
}

async function loadCoins(): Promise<Coin[]> {
  const coins: Coin[] = [];
  for (const name of COINS) {
    const days = [...(await loadDays(name, "before")), ...(await loadDays(name, "test"))];
    const file = `${CACHE}${name}-rules.json`;
    if (!existsSync(file)) {
      const rules = await fetchBinanceSymbolRules(`${name}USDT`, "SPOT");
      writeFileSync(file, JSON.stringify(rules));
    }
    const rules = JSON.parse(readFileSync(file, "utf8")) as Record<keyof SymbolRules, string>;
    coins.push({
      name,
      candles: toCandles(name, days),
      rules: {
        tickSize: Number(rules.tickSize),
        stepSize: Number(rules.stepSize),
        minQuantity: Number(rules.minQuantity),
        maxQuantity: Number(rules.maxQuantity),
        minNotional: Number(rules.minNotional),
      },
    });
  }
  return coins;
}

async function download() {
  for (const { name, candles } of await loadCoins()) {
    const real = (await loadDays(name, "before")).length + (await loadDays(name, "test")).length;
    const last = candles[candles.length - 1].openTime.toISOString().slice(0, 10);
    console.log(`${name.padEnd(5)} ${candles.length} days until ${last}, ${candles.length - real} filled`);
  }
}

async function run() {
  const coins = await loadCoins();
  const double = runAll(coins, TREND_ENSEMBLE_WINDOWS, DOUBLE);
  const held = hold(coins, DOUBLE);
  const neighbours = [SHORTER, LONGER].map((windows) => runAll(coins, windows, DOUBLE).profit);
  const weeks = Array.from({ length: Math.ceil(DAYS / 7) }, (_, week) =>
    double.equity[Math.min((week + 1) * 7, DAYS)] - double.equity[week * 7]);
  const losingShare = getLosingShare(weeks);
  const ranked = [...double.coins].sort((left, right) => right - left);
  const sharpe = getSharpe(double.equity);
  const rules = [
    double.profit > 0,
    gains(double.coins) >= 12,
    gains(double.blocks) >= 3,
    total(ranked.slice(2)) > 0,
    getDrawdown(double.equity) <= 15,
    neighbours.every((profit) => profit > 0),
    losingShare <= 0.1,
    sharpe > getSharpe(held.equity),
  ];
  const verdict = rules.every(Boolean) ? "PASSED" : rules[0] && rules[7] ? "UNCLEAR" : "REJECTED";
  const describe = (equity: number[]) =>
    `${percent((equity[equity.length - 1] / equity[0] - 1) * 100)}, Sharpe ${getSharpe(equity).toFixed(2)}, drawdown ${percent(getDrawdown(equity))}`;

  console.log(`Trend ensemble, 20 coins, 2025-03-20 to 2026-12-10: ${verdict}`);
  console.log(`  rules 1-8      ${rules.map((ok, index) => `${index + 1}:${ok ? "yes" : "NO"}`).join("  ")}`);
  console.log(`  double costs   ${money(double.profit)} USDT, ${describe(double.equity)}`);
  console.log(`  holding        ${describe(held.equity)}`);
  console.log(`  blocks         ${double.blocks.map(money).join("  ")}`);
  console.log(`  holding blocks ${double.blocks.map((_, block) => {
    const size = DAYS / BLOCKS;
    return percent((held.equity[(block + 1) * size] / held.equity[block * size] - 1) * 100);
  }).join("  ")}`);
  console.log(`  neighbours     ${neighbours.map(money).join("  ")}`);
  console.log(`  without best 2 ${money(total(ranked.slice(2)))}`);
  console.log(`  resamples      ${percent(losingShare * 100)} without profit`);
  coins.forEach(({ name }, index) => {
    const { fills, rejectedEntries, trades } = double.results[index];
    console.log(`  ${name.padEnd(5)} ${money(double.coins[index]).padStart(7)}  holding ${percent(held.coins[index] * 100)}, ${trades.length} trades, ${fills.length} fills, ${rejectedEntries} skipped`);
  });
  const fills = double.results.flatMap((result) => result.fills);
  const fees = total(fills.map(({ fee }) => fee));
  const slippage = total(fills.map(({ action, executionPrice, quantity }) => {
    const side = action === "BUY" ? 1 : -1;
    return (executionPrice * quantity * DOUBLE.slippageRate) / (1 + side * DOUBLE.slippageRate);
  }));
  console.log(`  fills          ${fills.length}, fees ${money(fees)}, slippage ${money(slippage)}`);
  console.log(`  invested       ${percent(getInvestedShare(coins, double.results) * 100)} on average`);
  console.log(`  normal costs   ${describe(runAll(coins, TREND_ENSEMBLE_WINDOWS, NORMAL).equity)}`);
  const limited = runAll(coins, TREND_ENSEMBLE_WINDOWS, DOUBLE_WITH_LIMITS);
  console.log(`  with limits    ${describe(limited.equity)}, ${limited.results.filter(({ riskLockedAt }) => riskLockedAt).length} locked`);
  for (const window of TREND_ENSEMBLE_WINDOWS) {
    console.log(`  window ${String(window).padEnd(8)}${describe(runAll(coins, [window], DOUBLE).equity)}`);
  }
  const bitcoin = toCandles("BTC", await loadDays("BTC", "test"));
  console.log(`  holding BTC    ${describe(hold([{ name: "BTC", candles: bitcoin, rules: null }], DOUBLE).equity)}`);
  console.log(`  cash at 4%     ${percent((1.04 ** (DAYS / 365) - 1) * 100)}`);
}

/** The average share of all accounts' equity in coins, at daily closes. */
function getInvestedShare(coins: Coin[], results: ReturnType<typeof runCoin>[]): number {
  const invested = new Array<number>(DAYS).fill(0);
  results.forEach(({ fills }, index) => {
    const changes = new Map<number, number>();
    for (const { candleOpenTime, action, quantity } of fills) {
      const time = candleOpenTime.getTime();
      changes.set(time, (changes.get(time) ?? 0) + (action === "BUY" ? quantity : -quantity));
    }
    let quantity = 0;
    for (const { openTime, close } of coins[index].candles) {
      const day = (openTime.getTime() - START) / DAY_MS;
      if (day >= 0) {
        quantity += changes.get(openTime.getTime()) ?? 0;
        invested[day] += quantity * close;
      }
    }
  });
  const equity = combine(results.map((result) => result.equity));
  return calculateMean(invested.map((value, day) => value / equity[day + 1]));
}

const command = { check, download, run }[process.argv[2] ?? ""];
if (!command) {
  throw new Error("Use check, download, or run");
}
await command();
