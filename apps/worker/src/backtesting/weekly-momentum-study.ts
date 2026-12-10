/**
 * What: Runs study 7 of docs/strategy-research.md: each week, hold the strongest Spot coins.
 * Why: The rules were fixed before the run. History and results go to a local folder.
 *
 *   npx tsx src/backtesting/weekly-momentum-study.ts universe   coins before each block
 *   npx tsx src/backtesting/weekly-momentum-study.ts download   daily candles and gaps
 *   npx tsx src/backtesting/weekly-momentum-study.ts run        once
 *   npx tsx src/backtesting/weekly-momentum-study.ts report
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  calculateBuyAndHoldBenchmark,
  calculateMean,
  calculateVolatility,
  createWeeklyMomentumStrategy,
  defaultBacktestConfig,
  rankWeekly,
  runBacktestEngine,
  TAKER_FEE_RATES,
  WEEKLY_MOMENTUM,
  type BacktestConfig,
  type BacktestResult,
  type Candle,
  type WeeklyMomentumSettings,
} from "@trafind/trading-core";
import { downloadCandles, fetchArchive, inParallel, loadHistoryCandles, toMs } from "./study-history.js";
import { getLosingShare } from "./study-tools.js";

const DAY_MS = 86_400_000;
const CACHE = fileURLToPath(new URL("../../.study-cache/study-7/", import.meta.url));

export const BLOCK_STARTS = [
  "2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01",
  "2024-12-10", "2025-06-10", "2025-12-10", "2026-06-10",
];
const UNIVERSE_SIZE = 20;
const VOLUME_DAYS = 30;
const LISTED_DAYS = 90;
/** Dollar-linked coins, gold, wrapped coins and leveraged tokens follow something else. */
const LEFT_OUT = new Set([
  "USDC", "BUSD", "TUSD", "USDP", "PAX", "DAI", "FDUSD", "USDS", "USDSB", "SUSD", "UST", "USDE", "PYUSD",
  "XUSD", "USD1", "RLUSD", "BFUSD", "AEUR", "EUR", "EURI", "GBP", "AUD", "TRY", "BRL", "RUB", "UAH",
  "NGN", "ZAR", "PLN", "ARS", "JPY", "MXN", "COP", "CZK", "IDRT", "BIDR", "BVND", "PAXG", "XAUT",
  "WBTC", "WBETH", "BETH", "BNSOL", "U", "USDT",
]);

async function listSpotSymbols(): Promise<string[]> {
  const symbols: string[] = [];
  let marker = "";
  for (;;) {
    const page = await (
      await fetch(
        `https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/spot/monthly/klines/&marker=${marker}`,
      )
    ).text();
    symbols.push(...[...page.matchAll(/<Prefix>data\/spot\/monthly\/klines\/([^</]+)\/<\/Prefix>/g)].map((m) => m[1]));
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

/** Median daily USDT volume of the 30 days before `start`, if the pair traded 90 days before it. */
async function readVolume(symbol: string, start: number): Promise<number | null> {
  const months = new Set<string>();
  for (let day = start - LISTED_DAYS * DAY_MS; day < start; day += DAY_MS) {
    months.add(new Date(day).toISOString().slice(0, 7));
  }
  const days = new Map<number, number>();
  for (const month of months) {
    const text = await fetchArchive(`spot/monthly/klines/${symbol}/1d/${symbol}-1d-${month}.zip`);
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

async function chooseUniverse() {
  mkdirSync(CACHE, { recursive: true });
  const file = `${CACHE}universe.json`;
  if (existsSync(file)) {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, string[]>;
  }
  const symbols = (await listSpotSymbols()).filter((symbol) => !isLeftOut(symbol));
  console.log("archived USDT pairs kept", symbols.length);
  const universe: Record<string, string[]> = {};
  for (const date of BLOCK_STARTS) {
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

const BLOCK_END = "2026-12-10";
const PERIODS = { long: [0, 1, 2, 3], short: [4, 5, 6, 7] } as const;
type PeriodName = keyof typeof PERIODS;
const HISTORY_DAYS = 60;
const MAX_MISSING_DAYS = 3;
const CAPITAL = 1_000;

const blockRange = (block: number) => ({
  start: Date.parse(BLOCK_STARTS[block]),
  end: Date.parse(block === 3 ? "2024-12-10" : (BLOCK_STARTS[block + 1] ?? BLOCK_END)),
});
const historyRange = (block: number) => ({
  start: blockRange(block).start - HISTORY_DAYS * DAY_MS,
  end: blockRange(block).end,
});

/**
 * A pair ends at its first gap of more than 3 days. Binance has given a stopped pair's symbol
 * to a new coin (LUNA in May 2022), so what follows such a gap is not the same coin.
 */
function loadCoin(symbol: string, block: number): Candle[] {
  const { candles, missing } = loadHistoryCandles(symbol, "SPOT", "1d", historyRange(block));
  const gaps = new Set(missing);
  const cut = missing.find((time) => [1, 2, 3].every((day) => gaps.has(time + day * DAY_MS)));
  return cut === undefined ? candles : candles.filter(({ openTime }) => openTime.getTime() < cut);
}

function readUniverse(): Record<string, string[]> {
  return JSON.parse(readFileSync(`${CACHE}universe.json`, "utf8")) as Record<string, string[]>;
}

async function download() {
  const universe = readUniverse();
  for (let block = 0; block < BLOCK_STARTS.length; block++) {
    const symbols = [...new Set([...universe[BLOCK_STARTS[block]], "BTCUSDT"])];
    await inParallel(symbols, (symbol) => downloadCandles(symbol, "SPOT", "1d", historyRange(block)), 4);
    for (const symbol of symbols) {
      const { candles, missing } = loadHistoryCandles(symbol, "SPOT", "1d", historyRange(block));
      const used = loadCoin(symbol, block);
      const left = missing.filter((time) => time <= used[used.length - 1].openTime.getTime());
      const last = used.at(-1)?.openTime.toISOString().slice(0, 10);
      if (missing.length > 0 || last !== new Date(blockRange(block).end - DAY_MS).toISOString().slice(0, 10)) {
        console.log(BLOCK_STARTS[block], symbol, "candles", candles.length, "missing days", missing.length, "used until", last);
      }
      if (left.length > MAX_MISSING_DAYS) {
        throw new Error(`${symbol} misses ${left.length} days`);
      }
    }
    console.log(BLOCK_STARTS[block], "loaded", symbols.length);
  }
}

const costs = (times: 0 | 1 | 2): BacktestConfig => ({
  ...defaultBacktestConfig,
  initialCapital: CAPITAL,
  feeRate: TAKER_FEE_RATES.SPOT * times,
  slippageRate: defaultBacktestConfig.slippageRate * times,
  maxDailyLoss: 1,
  maxDrawdown: 1,
});

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

interface Block {
  coins: { symbol: string; result: BacktestResult | null }[];
  /** Portfolio value at each day's close, from the block's first day. */
  curve: { time: number; equity: number }[];
  held: number[];
}

function loadBlock(block: number) {
  const universe = readUniverse()[BLOCK_STARTS[block]];
  return new Map(universe.map((symbol) => [symbol, loadCoin(symbol, block)]));
}

function runBlock(block: number, coins: Map<string, Candle[]>, settings: WeeklyMomentumSettings, config: BacktestConfig): Block {
  const { start, end } = blockRange(block);
  const shares = rankWeekly(coins, settings);
  const days: number[] = [];
  for (let day = start; day < end; day += DAY_MS) {
    days.push(day + DAY_MS - 1);
  }
  const results = [...coins].map(([symbol, candles]) => {
    const used = candles.filter(({ openTime }) => openTime.getTime() >= start && openTime.getTime() < end);
    return {
      symbol,
      result: used.length < 2 ? null : runBacktestEngine({ candles: used, strategy: createWeeklyMomentumStrategy(symbol, shares), config }),
    };
  });
  const values = results.map(({ result }) => {
    const byTime = new Map(result?.equityCurve.map(({ time, equity }) => [time.getTime(), equity]) ?? []);
    let last = CAPITAL;
    return days.map((time) => (last = byTime.get(time) ?? last));
  });
  const held = [...shares].filter(([time]) => time >= start && time < end).map(([, chosen]) => chosen.size);
  return {
    coins: results,
    curve: days.map((time, day) => ({ time, equity: CAPITAL + total(values.map((value) => value[day] - CAPITAL)) })),
    held,
  };
}

/** Equal amounts of the block's coins bought at its first open, sold at the last close. */
function hold(coins: Map<string, Candle[]>, block: number) {
  const { start, end } = blockRange(block);
  const { feeRate, slippageRate } = costs(2);
  const share = CAPITAL / coins.size;
  const values = [...coins.values()].map((candles) => {
    const used = candles.filter(({ openTime }) => openTime.getTime() >= start && openTime.getTime() < end);
    if (used.length < 2) {
      return null;
    }
    const held = calculateBuyAndHoldBenchmark({ candles: used, initialCapital: share, feeRate, slippageRate });
    return new Map(used.map(({ closeTime, close }, day) => [closeTime.getTime(), day === used.length - 1 ? held.finalEquity : close * held.quantity]));
  });
  const curve: number[] = [];
  const last = values.map(() => share);
  for (let day = start; day < end; day += DAY_MS) {
    values.forEach((value, coin) => {
      last[coin] = value?.get(day + DAY_MS - 1) ?? last[coin];
    });
    curve.push(total(last));
  }
  return curve;
}

const toReturns = (equity: number[]) => equity.slice(1).map((value, index) => value / equity[index] - 1);
function getSharpe(returns: number[]) {
  const deviation = calculateVolatility(returns);
  return deviation === 0 ? 0 : (calculateMean(returns) / deviation) * Math.sqrt(365);
}
function getDrawdown(equity: number[]) {
  let peak = equity[0];
  return equity.reduce((worst, value) => Math.max(worst, 1 - value / (peak = Math.max(peak, value))), 0);
}
const toWeeks = (equity: number[]) => {
  const weeks: number[] = [];
  for (let day = 0; day + 7 < equity.length; day += 7) {
    weeks.push(equity[day + 7] - equity[day]);
  }
  return weeks;
};

function summarize(blocks: Block[], holding: number[][], withDetail: boolean) {
  const equity = blocks.map(({ curve }) => curve.map(({ equity: value }) => value));
  const trades = blocks.flatMap(({ coins }) => coins.flatMap(({ symbol, result }) => (result?.trades ?? []).map((trade) => ({ symbol, ...trade }))));
  const byCoin = new Map<string, number>();
  for (const { coins } of blocks) {
    for (const { symbol, result } of coins) {
      byCoin.set(symbol, (byCoin.get(symbol) ?? 0) + (result ? result.finalPortfolio.equity - CAPITAL : 0));
    }
  }
  const coinProfits = [...byCoin].sort((left, right) => right[1] - left[1]);
  const blocksReturn = equity.map((curve) => curve[curve.length - 1] / CAPITAL - 1);
  const won = trades.filter(({ pnl }) => pnl > 0);
  return {
    profit: total(equity.map((curve) => curve[curve.length - 1] - CAPITAL)) / CAPITAL,
    blocks: blocksReturn,
    holdingBlocks: holding.map((curve) => curve[curve.length - 1] / CAPITAL - 1),
    sharpe: getSharpe(equity.flatMap(toReturns)),
    holdingSharpe: getSharpe(holding.flatMap(toReturns)),
    drawdown: Math.max(...equity.map(getDrawdown)),
    holdingDrawdown: Math.max(...holding.map(getDrawdown)),
    trades: trades.length,
    winRate: trades.length ? won.length / trades.length : 0,
    heldAverage: calculateMean(blocks.flatMap(({ held }) => held)),
    best: coinProfits[0],
    worst: coinProfits[coinProfits.length - 1],
    losingShare: getLosingShare(equity.flatMap(toWeeks)),
    curves: withDetail ? equity : undefined,
    holdingCurves: withDetail ? holding : undefined,
    coinProfits: withDetail ? coinProfits : undefined,
    list: withDetail ? trades.map(({ symbol, entryTime, exitTime, pnl }) => ({ symbol, entryTime, exitTime, pnl })) : undefined,
  };
}
type Summary = ReturnType<typeof summarize>;

const CANDIDATES: Record<string, WeeklyMomentumSettings> = {
  A: WEEKLY_MOMENTUM,
  B: { ...WEEKLY_MOMENTUM, volatilityTarget: 0.8 },
};
function neighboursOf(name: string): WeeklyMomentumSettings[] {
  const base = CANDIDATES[name];
  return [
    { ...base, lookback: 14 },
    { ...base, lookback: 28 },
    { ...base, hold: 3 },
    { ...base, hold: 5 },
    ...(base.volatilityTarget === null ? [] : [{ ...base, volatilityTarget: 0.6 }, { ...base, volatilityTarget: 1 }]),
  ];
}

function runPeriod(period: PeriodName, settings: WeeklyMomentumSettings, times: 0 | 1 | 2, loaded: Map<string, Candle[]>[], withDetail: boolean) {
  const blocks = PERIODS[period].map((block) => runBlock(block, loaded[block], settings, costs(times)));
  return summarize(blocks, PERIODS[period].map((block) => hold(loaded[block], block)), withDetail);
}

function run() {
  const loaded = BLOCK_STARTS.map((_, block) => loadBlock(block));
  const btc = BLOCK_STARTS.map((_, block) => new Map([["BTCUSDT", loadHistoryCandles("BTCUSDT", "SPOT", "1d", historyRange(block)).candles]]));
  const output: Record<string, unknown> = {};
  for (const [name, settings] of Object.entries(CANDIDATES)) {
    const periods = Object.fromEntries(
      (["long", "short"] as const).map((period) => [
        period,
        {
          double: runPeriod(period, settings, 2, loaded, true),
          normal: runPeriod(period, settings, 1, loaded, false),
          free: runPeriod(period, settings, 0, loaded, false),
          bitcoin: getSharpe(PERIODS[period].flatMap((block) => toReturns(hold(btc[block], block)))),
        },
      ]),
    );
    const longProfit = (periods.long.double as Summary).profit;
    const neighbours = longProfit > 0 ? neighboursOf(name).map((neighbour) => runPeriod("long", neighbour, 2, loaded, false).profit) : null;
    output[name] = { periods, neighbours };
    console.log(name, "done");
  }
  writeFileSync(`${CACHE}result.json`, JSON.stringify(output));
}

function report() {
  const results = JSON.parse(readFileSync(`${CACHE}result.json`, "utf8")) as Record<
    string,
    { periods: Record<PeriodName, { double: Summary; normal: Summary; free: Summary; bitcoin: number }>; neighbours: number[] | null }
  >;
  const pct = (value: number) => `${(100 * value).toFixed(1)}%`;
  for (const [name, { periods, neighbours }] of Object.entries(results)) {
    const long = periods.long.double;
    const short = periods.short.double;
    const beat = long.blocks.filter((value, block) => value > long.holdingBlocks[block]).length;
    const rules = [
      long.profit > 0,
      long.sharpe > long.holdingSharpe,
      long.drawdown < long.holdingDrawdown,
      beat >= 3,
      long.profit - long.best[1] / CAPITAL > 0,
      neighbours !== null && neighbours.every((profit) => profit > 0),
      long.losingShare <= 0.05,
      long.trades >= 100,
      short.profit > 0,
      short.sharpe > short.holdingSharpe,
      short.losingShare <= 0.2,
    ];
    const verdict = rules.every(Boolean) ? "PASSED" : rules[0] && rules[8] ? "UNCLEAR" : "REJECTED";
    console.log(`\n${name}: ${verdict}, fails ${rules.flatMap((ok, index) => (ok ? [] : [index + 1])).join(" ") || "nothing"}`);
    for (const period of ["long", "short"] as const) {
      for (const cost of ["double", "normal", "free"] as const) {
        const s = periods[period][cost];
        console.log(
          `  ${period} ${cost.padEnd(6)} ${pct(s.profit).padStart(7)}  Sh ${s.sharpe.toFixed(2)}  dd ${pct(s.drawdown)}  ${s.trades} buys  win ${pct(s.winRate)}  held ${s.heldAverage.toFixed(1)}  lose ${pct(s.losingShare)}  blocks ${s.blocks.map(pct).join(" ")}`,
        );
      }
      const s = periods[period].double;
      console.log(
        `  ${period} holding ${s.holdingBlocks.map(pct).join(" ")} Sh ${s.holdingSharpe.toFixed(2)} dd ${pct(s.holdingDrawdown)} | bitcoin Sh ${periods[period].bitcoin.toFixed(2)} | best ${s.best[0]} ${s.best[1].toFixed(0)} worst ${s.worst[0]} ${s.worst[1].toFixed(0)}`,
      );
    }
    console.log(`  neighbours ${neighbours?.map(pct).join(" ") ?? "not run"}`);
  }
}

const [command] = process.argv.slice(2);
if (command === "universe") {
  await chooseUniverse();
} else if (command === "download") {
  await download();
} else if (command === "run") {
  run();
} else if (command === "report") {
  report();
} else {
  throw new Error("Use universe, download, run, or report");
}
