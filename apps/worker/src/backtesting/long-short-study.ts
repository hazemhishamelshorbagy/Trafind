/**
 * What: Runs study 8 of docs/strategy-research.md: each week, buy the strongest Futures
 * coins and sell the weakest.
 * Why: The rules were fixed before the run. History and results go to a local folder.
 * Study 10 (reversal-study.ts) reuses its data and code.
 *
 *   npx tsx src/backtesting/long-short-study.ts universe   coins before each block
 *   npx tsx src/backtesting/long-short-study.ts download   hourly candles, funding, gaps
 *   npx tsx src/backtesting/long-short-study.ts run        once
 *   npx tsx src/backtesting/long-short-study.ts report
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  aggregateCandles,
  calculateMean,
  calculateVolatility,
  createWeeklyLongShortStrategy,
  defaultBacktestConfig,
  getHoldDays,
  rankWeeklyLongShort,
  runBacktestEngine,
  TAKER_FEE_RATES,
  WEEKLY_LONG_SHORT,
  type BacktestConfig,
  type BacktestResult,
  type Candle,
  type WeeklyLongShortSettings,
} from "@trafind/trading-core";
import { downloadCandles, downloadFunding, fetchArchive, inParallel, loadHistoryCandles, loadHistoryFunding, toMs } from "./study-history.js";
import { getLosingShare } from "./study-tools.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const CACHE = fileURLToPath(new URL("../../.study-cache/study-8/", import.meta.url));

export const BLOCK_STARTS = [
  "2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01",
  "2024-12-10", "2025-06-10", "2025-12-10", "2026-06-10",
];
const BLOCK_END = "2026-12-10";
export const PERIODS = { long: [0, 1, 2, 3], short: [4, 5, 6, 7] } as const;
export type PeriodName = keyof typeof PERIODS;
const UNIVERSE_SIZE = 20;
const VOLUME_DAYS = 30;
const LISTED_DAYS = 90;
/** Days before a block: 21 for the first ranking, and a week to spare. */
const HISTORY_DAYS = 35;
/** A pair ends at its first gap longer than this. */
const MAX_GAP_HOURS = 72;
export const CAPITAL = 1_000;
/** Dollar-linked coins, gold, wrapped coins, leveraged tokens and index contracts follow something else. */
const LEFT_OUT = new Set([
  "USDC", "BUSD", "TUSD", "USDP", "PAX", "DAI", "FDUSD", "USDS", "USDSB", "SUSD", "UST", "USDE", "PYUSD",
  "XUSD", "USD1", "RLUSD", "BFUSD", "AEUR", "EUR", "EURI", "GBP", "AUD", "TRY", "BRL", "RUB", "UAH",
  "NGN", "ZAR", "PLN", "ARS", "JPY", "MXN", "COP", "CZK", "IDRT", "BIDR", "BVND", "PAXG", "XAUT",
  "WBTC", "WBETH", "BETH", "BNSOL", "U", "USDT", "BTCDOM", "DEFI", "FOOTBALL", "BLUEBIRD", "XAU", "XAG",
]);

async function listFuturesSymbols(): Promise<string[]> {
  const symbols: string[] = [];
  let marker = "";
  for (;;) {
    const page = await (
      await fetch(
        `https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/futures/um/monthly/klines/&marker=${marker}`,
      )
    ).text();
    symbols.push(...[...page.matchAll(/<Prefix>data\/futures\/um\/monthly\/klines\/([^</]+)\/<\/Prefix>/g)].map((m) => m[1]));
    const next = page.match(/<NextMarker>([^<]+)/);
    if (!next || !page.includes("<IsTruncated>true")) {
      return symbols;
    }
    marker = encodeURIComponent(next[1]);
  }
}

const isLeftOut = (symbol: string) => {
  const coin = symbol.slice(0, -4);
  return !/^[A-Z0-9]+USDT$/.test(symbol) || LEFT_OUT.has(coin) || /(UP|DOWN|BULL|BEAR)$/.test(coin);
};

/** Median daily USDT volume of the 30 days before `start`, if the contract traded 90 days before it. */
async function readVolume(symbol: string, start: number): Promise<number | null> {
  const months = new Set<string>();
  for (let day = start - LISTED_DAYS * DAY_MS; day < start; day += DAY_MS) {
    months.add(new Date(day).toISOString().slice(0, 7));
  }
  const days = new Map<number, number>();
  for (const month of months) {
    const text = await fetchArchive(`futures/um/monthly/klines/${symbol}/1d/${symbol}-1d-${month}.zip`);
    for (const line of text?.split("\n") ?? []) {
      const values = line.split(",");
      const time = toMs(Number(values[0]));
      if (values.length > 7 && time < start) {
        days.set(time, Number(values[7]));
      }
    }
  }
  const first = Math.min(...days.keys());
  if (!days.has(start - DAY_MS) || first > start - LISTED_DAYS * DAY_MS) {
    return null;
  }
  const recent = [...days].filter(([time]) => time >= start - VOLUME_DAYS * DAY_MS).map(([, v]) => v).sort((a, b) => a - b);
  return (recent[(recent.length - 1) >> 1] + recent[recent.length >> 1]) / 2;
}

/**
 * Contracts that Binance says follow something other than a coin: shares, metals, oil and
 * indexes. Its list holds only contracts trading now; those that stopped earlier all followed coins.
 */
async function listNotCoins(): Promise<Set<string>> {
  const info = (await (await fetch("https://fapi.binance.com/fapi/v1/exchangeInfo")).json()) as {
    symbols: { symbol: string; underlyingType: string }[];
  };
  return new Set(info.symbols.filter(({ underlyingType }) => underlyingType !== "COIN").map(({ symbol }) => symbol));
}

/** Blocks already chosen are kept, so only a missing one is chosen again. */
async function chooseUniverse() {
  mkdirSync(CACHE, { recursive: true });
  const file = `${CACHE}universe.json`;
  const universe = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as Record<string, string[]>;
  const notCoins = await listNotCoins();
  const symbols = (await listFuturesSymbols()).filter((symbol) => !isLeftOut(symbol) && !notCoins.has(symbol));
  console.log("archived USDT contracts kept", symbols.length, "not coins", [...notCoins].join(" "));
  for (const date of BLOCK_STARTS.filter((start) => !universe[start])) {
    const start = Date.parse(date);
    const volumes = await inParallel(symbols, (symbol) => readVolume(symbol, start), 12);
    const ranked = symbols
      .map((symbol, index) => [symbol, volumes[index]] as const)
      .filter((entry): entry is readonly [string, number] => entry[1] !== null)
      .sort((left, right) => right[1] - left[1]);
    universe[date] = ranked.slice(0, UNIVERSE_SIZE).map(([symbol]) => symbol);
    console.log(date, ranked.length, "ranked:", ranked.slice(0, UNIVERSE_SIZE).map(([s, v]) => `${s.slice(0, -4)} ${(v / 1e6).toFixed(0)}`).join(", "));
  }
  writeFileSync(file, JSON.stringify(universe, null, 1));
  return universe;
}

const blockRange = (block: number) => ({
  start: Date.parse(BLOCK_STARTS[block]),
  end: Date.parse(block === 3 ? "2024-12-10" : (BLOCK_STARTS[block + 1] ?? BLOCK_END)),
});
const historyRange = (block: number) => ({
  start: blockRange(block).start - HISTORY_DAYS * DAY_MS,
  end: blockRange(block).end,
});

export interface Coin {
  symbol: string;
  hourly: Candle[];
  daily: Candle[];
  funding: Map<number, number>;
  missingFunding: number;
}

/**
 * A contract ends at its first stretch of more than 72 hours without trading: hours that are
 * missing or have no volume. Binance keeps publishing flat candles for a stopped contract
 * (TON from 23 June 2026), and has given a stopped symbol to a new coin.
 */
export function loadCoin(symbol: string, block: number): Coin {
  const range = historyRange(block);
  const { candles } = loadHistoryCandles(symbol, "USD_M_FUTURES", "1h", range);
  let cut: number | undefined;
  for (let index = 0, quiet = 0; index < candles.length && cut === undefined; index++) {
    quiet = candles[index].volume === 0 ? quiet + 1 : 0;
    if (quiet > MAX_GAP_HOURS) {
      cut = candles[index - quiet + 1].openTime.getTime();
    }
  }
  let hourly = cut === undefined ? candles : candles.filter(({ openTime }) => openTime.getTime() < cut);
  // Whole days only, so a daily close is always the last hour of its day.
  const lastDay = hourly.length ? hourly[hourly.length - 1].closeTime.getTime() + 1 : 0;
  hourly = hourly.filter(({ openTime }) => openTime.getTime() < lastDay - (lastDay % DAY_MS));
  const firstDay = hourly.findIndex(({ openTime }) => openTime.getTime() % DAY_MS === 0);
  hourly = firstDay < 0 ? [] : hourly.slice(firstDay);
  const { rates, missing: missingFunding } = loadHistoryFunding(symbol, range, hourly);
  return { symbol, hourly, daily: hourly.length ? aggregateCandles(hourly, "1d") : [], funding: rates, missingFunding: missingFunding.length };
}

export function readUniverse(): Record<string, string[]> {
  return JSON.parse(readFileSync(`${CACHE}universe.json`, "utf8")) as Record<string, string[]>;
}

async function download() {
  const universe = readUniverse();
  for (let block = 0; block < BLOCK_STARTS.length; block++) {
    const symbols = [...new Set([...universe[BLOCK_STARTS[block]], "BTCUSDT"])];
    await inParallel(symbols, async (symbol) => {
      await downloadCandles(symbol, "USD_M_FUTURES", "1h", historyRange(block));
      await downloadFunding(symbol, historyRange(block));
    }, 3);
    for (const symbol of symbols) {
      const { missing } = loadHistoryCandles(symbol, "USD_M_FUTURES", "1h", historyRange(block));
      const coin = loadCoin(symbol, block);
      const last = coin.hourly.at(-1)?.closeTime.toISOString().slice(0, 13);
      const used = missing.filter((time) => coin.hourly.length && time <= coin.hourly[coin.hourly.length - 1].openTime.getTime());
      if (used.length || coin.missingFunding || last !== new Date(blockRange(block).end - 1).toISOString().slice(0, 13)) {
        console.log(BLOCK_STARTS[block], symbol, "missing hours", used.length, "missing funding", coin.missingFunding, "used until", last);
      }
    }
    console.log(BLOCK_STARTS[block], "loaded", symbols.length);
  }
}

export const costs = (times: 0 | 1 | 2): BacktestConfig => ({
  ...defaultBacktestConfig,
  initialCapital: CAPITAL,
  feeRate: TAKER_FEE_RATES.USD_M_FUTURES * times,
  slippageRate: defaultBacktestConfig.slippageRate * times,
  // Each position uses its whole account; the emergency stop is the only exit besides the ranking.
  riskPerTrade: 1,
  maxDailyLoss: 1,
  maxDrawdown: 1,
});

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
export const dayEnds = (block: number) => {
  const { start, end } = blockRange(block);
  const days: number[] = [];
  for (let day = start; day < end; day += DAY_MS) {
    days.push(day + DAY_MS - 1);
  }
  return days;
};

export interface Block {
  coins: { symbol: string; result: BacktestResult | null }[];
  /** Portfolio value at each day's close, from the block's first day. */
  curve: number[];
  held: number[];
}

export function runBlock(block: number, coins: Coin[], settings: WeeklyLongShortSettings, config: BacktestConfig, outAfterStop = false): Block {
  const { start, end } = blockRange(block);
  const capital = 2 * settings.hold * CAPITAL;
  const sides = rankWeeklyLongShort(new Map(coins.map(({ symbol, daily }) => [symbol, daily])), settings);
  const results = coins.map((coin) => {
    const used = coin.hourly.filter(({ openTime }) => openTime.getTime() >= start && openTime.getTime() < end);
    return {
      symbol: coin.symbol,
      result:
        used.length < 2
          ? null
          : runBacktestEngine({
              candles: used,
              strategy: createWeeklyLongShortStrategy(coin.symbol, sides, {
                outAfterStop,
                holdDays: getHoldDays(settings),
                reversal: settings.reversal,
              }),
              config,
              futures: { fundingRates: coin.funding },
            }),
    };
  });
  const days = dayEnds(block);
  const values = results.map(({ result }) => {
    const byTime = new Map(result?.equityCurve.map(({ time, equity }) => [time.getTime(), equity]) ?? []);
    let last = CAPITAL;
    return days.map((time) => (last = byTime.get(time) ?? byTime.get(time + 1) ?? last));
  });
  const held = [...sides].filter(([time]) => time >= start && time < end).map(([, chosen]) => chosen.size);
  return {
    coins: results,
    curve: days.map((_, day) => capital + total(values.map((value) => value[day] - CAPITAL))),
    held,
  };
}

/** Daily closes of an equal holding of the block's coins, for comparison only. */
export function hold(coins: Coin[], block: number): number[] {
  const days = dayEnds(block);
  const lines = coins.map(({ daily }) => new Map(daily.map(({ closeTime, close }) => [closeTime.getTime(), close])));
  const firsts = lines.map((line) => days.map((day) => line.get(day)).find((value) => value !== undefined));
  const last = lines.map(() => 1);
  return days.map((day) => {
    lines.forEach((line, coin) => {
      const close = line.get(day);
      if (close !== undefined && firsts[coin]) {
        last[coin] = close / firsts[coin]!;
      }
    });
    return CAPITAL * calculateMean(last);
  });
}

export const toReturns = (equity: number[]) => equity.slice(1).map((value, index) => value / equity[index] - 1);
function getSharpe(returns: number[]) {
  const deviation = calculateVolatility(returns);
  return deviation === 0 ? 0 : (calculateMean(returns) / deviation) * Math.sqrt(365);
}
function getDrawdown(equity: number[]) {
  let peak = equity[0];
  return equity.reduce((worst, value) => Math.max(worst, 1 - value / (peak = Math.max(peak, value))), 0);
}
export function correlation(left: number[], right: number[]) {
  const a = calculateMean(left);
  const b = calculateMean(right);
  let up = 0;
  let x = 0;
  let y = 0;
  left.forEach((value, index) => {
    up += (value - a) * (right[index] - b);
    x += (value - a) ** 2;
    y += (right[index] - b) ** 2;
  });
  return x && y ? up / Math.sqrt(x * y) : 0;
}
const toWeeks = (equity: number[]) => {
  const weeks: number[] = [];
  for (let day = 0; day + 7 < equity.length; day += 7) {
    weeks.push(equity[day + 7] - equity[day]);
  }
  return weeks;
};

export function summarize(blocks: Block[], holding: number[][], bitcoin: number[][], capital: number, withDetail: boolean) {
  const equity = blocks.map(({ curve }) => curve);
  const trades = blocks.flatMap(({ coins }) => coins.flatMap(({ symbol, result }) => (result?.trades ?? []).map((trade) => ({ symbol, ...trade }))));
  const byCoin = new Map<string, number>();
  for (const { coins } of blocks) {
    for (const { symbol, result } of coins) {
      byCoin.set(symbol, (byCoin.get(symbol) ?? 0) + (result ? result.finalPortfolio.equity - CAPITAL : 0));
    }
  }
  const coinProfits = [...byCoin].sort((left, right) => right[1] - left[1]);
  const weeks = equity.flatMap(toWeeks);
  const won = trades.filter(({ pnl }) => pnl > 0);
  const side = (name: "LONG" | "SHORT") => total(trades.filter((trade) => trade.side === name).map(({ pnl }) => pnl)) / capital;
  return {
    profit: total(equity.map((curve) => curve[curve.length - 1] - capital)) / capital,
    blocks: equity.map((curve) => curve[curve.length - 1] / capital - 1),
    holdingBlocks: holding.map((curve) => curve[curve.length - 1] / CAPITAL - 1),
    sharpe: getSharpe(equity.flatMap(toReturns)),
    holdingSharpe: getSharpe(holding.flatMap(toReturns)),
    bitcoinSharpe: getSharpe(bitcoin.flatMap(toReturns)),
    bitcoinCorrelation: correlation(equity.flatMap(toReturns), bitcoin.flatMap(toReturns)),
    drawdown: Math.max(...equity.map(getDrawdown)),
    holdingDrawdown: Math.max(...holding.map(getDrawdown)),
    worstWeek: Math.min(...weeks) / capital,
    trades: trades.length,
    winRate: trades.length ? won.length / trades.length : 0,
    longProfit: side("LONG"),
    shortProfit: side("SHORT"),
    funding: total(trades.map(({ funding }) => funding)) / capital,
    stops: trades.filter(({ exitReason }) => exitReason === "STOP_LOSS").length,
    heldAverage: calculateMean(blocks.flatMap(({ held }) => held)),
    best: coinProfits[0],
    worst: coinProfits[coinProfits.length - 1],
    losingShare: getLosingShare(weeks),
    curves: withDetail ? equity : undefined,
    holdingCurves: withDetail ? holding : undefined,
    coinProfits: withDetail ? coinProfits : undefined,
    list: withDetail
      ? trades.map(({ symbol, side: way, entryTime, exitTime, entryPrice, exitPrice, exitReason, pnl, funding }) => ({ symbol, side: way, entryTime, exitTime, entryPrice, exitPrice, exitReason, pnl, funding }))
      : undefined,
  };
}
export type Summary = ReturnType<typeof summarize>;

export const CANDIDATES: Record<string, WeeklyLongShortSettings> = {
  A: WEEKLY_LONG_SHORT,
  B: { ...WEEKLY_LONG_SHORT, onlyWithTrend: true },
};
function neighboursOf(name: string): WeeklyLongShortSettings[] {
  const base = CANDIDATES[name];
  return [
    { ...base, lookback: 14 },
    { ...base, lookback: 28 },
    { ...base, hold: 3 },
    { ...base, hold: 5 },
  ];
}

function run() {
  const universe = readUniverse();
  const loaded = BLOCK_STARTS.map((date, block) => universe[date].map((symbol) => loadCoin(symbol, block)));
  const bitcoin = BLOCK_STARTS.map((_, block) => {
    const btc = loadCoin("BTCUSDT", block);
    const closes = new Map(btc.daily.map(({ closeTime, close }) => [closeTime.getTime(), close]));
    return dayEnds(block).map((day) => closes.get(day)!);
  });
  const holding = BLOCK_STARTS.map((_, block) => hold(loaded[block], block));
  const runPeriod = (period: PeriodName, settings: WeeklyLongShortSettings, times: 0 | 1 | 2, withDetail: boolean) =>
    summarize(
      PERIODS[period].map((block) => runBlock(block, loaded[block], settings, costs(times))),
      PERIODS[period].map((block) => holding[block]),
      PERIODS[period].map((block) => bitcoin[block]),
      2 * settings.hold * CAPITAL,
      withDetail,
    );
  const output: Record<string, unknown> = {};
  for (const [name, settings] of Object.entries(CANDIDATES)) {
    const periods = Object.fromEntries(
      (["long", "short"] as const).map((period) => [
        period,
        { double: runPeriod(period, settings, 2, true), normal: runPeriod(period, settings, 1, false), free: runPeriod(period, settings, 0, false) },
      ]),
    );
    const longProfit = (periods.long.double as Summary).profit;
    const neighbours = longProfit > 0 ? neighboursOf(name).map((neighbour) => runPeriod("long", neighbour, 2, false).profit) : null;
    output[name] = { periods, neighbours };
    console.log(name, "done");
  }
  writeFileSync(`${CACHE}result.json`, JSON.stringify(output));
}

export function judge(
  periods: Record<PeriodName, { double: Summary }>,
  neighbours: number[] | null,
): boolean[] {
  const long = periods.long.double;
  const short = periods.short.double;
  const capital = 2 * WEEKLY_LONG_SHORT.hold * CAPITAL;
  return [
    long.profit > 0,
    long.sharpe >= 0.5,
    long.blocks.filter((value) => value > 0).length >= 3,
    Math.abs(long.bitcoinCorrelation) <= 0.3,
    long.drawdown < 0.4,
    long.worstWeek > -0.25,
    long.profit - long.best[1] / capital > 0,
    neighbours !== null && neighbours.every((profit) => profit > 0),
    long.losingShare <= 0.05,
    long.trades >= 100,
    short.profit > 0,
    short.sharpe > 0,
    short.losingShare <= 0.2,
  ];
}

function report() {
  const results = JSON.parse(readFileSync(`${CACHE}result.json`, "utf8")) as Record<
    string,
    { periods: Record<PeriodName, { double: Summary; normal: Summary; free: Summary }>; neighbours: number[] | null }
  >;
  const pct = (value: number) => `${(100 * value).toFixed(1)}%`;
  for (const [name, { periods, neighbours }] of Object.entries(results)) {
    const rules = judge(periods, neighbours);
    const verdict = rules.every(Boolean) ? "PASSED" : rules[0] && rules[10] ? "UNCLEAR" : "REJECTED";
    console.log(`\n${name}: ${verdict}, fails ${rules.flatMap((ok, index) => (ok ? [] : [index + 1])).join(" ") || "nothing"}`);
    for (const period of ["long", "short"] as const) {
      for (const cost of ["double", "normal", "free"] as const) {
        const s = periods[period][cost];
        console.log(
          `  ${period} ${cost.padEnd(6)} ${pct(s.profit).padStart(7)}  Sh ${s.sharpe.toFixed(2)}  dd ${pct(s.drawdown)}  worst week ${pct(s.worstWeek)}  corr ${s.bitcoinCorrelation.toFixed(2)}  ${s.trades} entries  win ${pct(s.winRate)}  long ${pct(s.longProfit)} short ${pct(s.shortProfit)} funding ${pct(s.funding)}  stops ${s.stops}  held ${s.heldAverage.toFixed(1)}  lose ${pct(s.losingShare)}  blocks ${s.blocks.map(pct).join(" ")}`,
        );
      }
      const s = periods[period].double;
      console.log(
        `  ${period} holding ${s.holdingBlocks.map(pct).join(" ")} Sh ${s.holdingSharpe.toFixed(2)} dd ${pct(s.holdingDrawdown)} | bitcoin Sh ${s.bitcoinSharpe.toFixed(2)} | best ${s.best[0]} ${s.best[1].toFixed(0)} worst ${s.worst[0]} ${s.worst[1].toFixed(0)}`,
      );
    }
    console.log(`  neighbours ${neighbours?.map(pct).join(" ") ?? "not run"}`);
  }
}

/**
 * Forward test 1 mechanics only: idea A with and without staying out after a stop, on study 8's
 * blocks. It prints counts and never profit, because these months cannot judge the idea.
 */
function mechanics() {
  const universe = readUniverse();
  for (const outAfterStop of [false, true]) {
    let entries = 0;
    let stops = 0;
    let reentries = 0;
    BLOCK_STARTS.forEach((date, block) => {
      const coins = universe[date].map((symbol) => loadCoin(symbol, block));
      for (const { result } of runBlock(block, coins, WEEKLY_LONG_SHORT, costs(2), outAfterStop).coins) {
        const trades = result?.trades ?? [];
        entries += trades.length;
        trades.forEach((trade, index) => {
          if (trade.exitReason !== "STOP_LOSS") return;
          stops += 1;
          const next = trades[index + 1];
          const week = 7 * 86_400_000;
          if (next && Math.floor((next.entryTime.getTime() - 4 * 86_400_000) / week) === Math.floor((trade.exitTime.getTime() - 4 * 86_400_000) / week)) {
            reentries += 1;
          }
        });
      }
    });
    console.log(`outAfterStop ${outAfterStop}: ${entries} positions, ${stops} stops, ${reentries} reopened in the same week`);
  }
}

// Only when run as a script, so study 10 can import it.
const isScript = process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href.toLowerCase() === import.meta.url.toLowerCase();
const [command] = isScript ? process.argv.slice(2) : [];
if (command === "mechanics") {
  mechanics();
} else if (command === "universe") {
  await chooseUniverse();
} else if (command === "download") {
  await download();
} else if (command === "run") {
  run();
} else if (command === "report") {
  report();
} else if (command !== undefined) {
  throw new Error("Use universe, download, run, or report");
}
