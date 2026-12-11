/**
 * What: Runs study 9 of docs/strategy-research.md: a Futures grid on SOLUSDT and BNBUSDT.
 * Why: The rules were fixed before the run. History and results go to a local folder.
 *
 *   npx tsx src/backtesting/grid-study.ts download   1-minute Futures candles and funding
 *   npx tsx src/backtesting/grid-study.ts run        once
 */
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  aggregateCandles,
  createGridStrategy,
  runBacktestEngine,
  TAKER_FEE_RATES,
  type BacktestConfig,
  type Candle,
  type GridRun,
} from "@trafind/trading-core";
import { downloadCandles, downloadFunding, loadHistoryCandles, loadHistoryFunding } from "./study-history.js";

const CACHE = fileURLToPath(new URL("../../.study-cache/study-9/", import.meta.url));
const SYMBOLS = ["SOLUSDT", "BNBUSDT"];
/** The tested period, and 70 days before it for the 50-day average. */
const RANGE = { start: Date.parse("2024-10-01T00:00:00Z"), end: Date.parse("2026-12-10T00:00:00Z") };
const TESTED_FROM = Date.parse("2024-12-10T00:00:00Z");
const RESULTS = `${CACHE}results.json`;
const CAPITAL = 1_000;
/** Binance's regular USD-M maker fee; market orders pay the taker fee. */
const MAKER_FEE_RATE = 0.0002;
const COSTS = { normal: 1, double: 2 } as const;
const LEVERAGES = [1, 3] as const;

const config = (costs: number): BacktestConfig => ({
  initialCapital: CAPITAL,
  feeRate: TAKER_FEE_RATES.USD_M_FUTURES * costs,
  slippageRate: 0.0005 * costs,
  // A grid has no risk-per-trade size and the rules set no drawdown lock.
  riskPerTrade: 0.01,
  maxOpenPositions: 1,
  maxDailyLoss: 1,
  maxDrawdown: 1,
});

function worstDrawdown(equity: number[]): number {
  let peak = -Infinity;
  let worst = 0;
  for (const value of equity) {
    peak = Math.max(peak, value);
    worst = Math.max(worst, 1 - value / peak);
  }
  return worst;
}

interface RunSummary {
  symbol: string;
  costs: keyof typeof COSTS;
  leverage: number;
  profit: number;
  profitPercent: number;
  worstDrawdown: number;
  grids: number;
  endings: Record<string, number>;
  long: number;
  short: number;
  /** Share of the tested minutes with a grid running and the close inside its range. */
  insideRange: number;
  fees: number;
  funding: number;
  bestGrid: number;
  withoutBestGrid: number;
  gridResults: number[];
}

function summarize(
  symbol: string,
  costs: keyof typeof COSTS,
  leverage: number,
  minutes: Candle[],
  grids: GridRun[],
  equity: number[],
  fills: { action: string; fee: number; fundingAmount: number }[],
): RunSummary {
  let inside = 0;
  let gridIndex = 0;
  for (const { openTime, close } of minutes) {
    const time = openTime.getTime();
    while (gridIndex < grids.length && grids[gridIndex].endedAt.getTime() < time) {
      gridIndex++;
    }
    const grid = grids[gridIndex];
    if (grid && grid.startedAt.getTime() <= time && close >= grid.lower && close <= grid.upper) {
      inside++;
    }
  }
  const results = grids.map(({ equityBefore, equityAfter }) => equityAfter - equityBefore);
  const profit = equity[equity.length - 1] - CAPITAL;
  const best = results.length ? Math.max(...results) : 0;
  const endings: Record<string, number> = {};
  for (const { endReason } of grids) {
    endings[endReason] = (endings[endReason] ?? 0) + 1;
  }
  return {
    symbol,
    costs,
    leverage,
    profit,
    profitPercent: (100 * profit) / CAPITAL,
    worstDrawdown: worstDrawdown(equity),
    grids: grids.length,
    endings,
    long: grids.filter(({ side }) => side === "LONG").length,
    short: grids.filter(({ side }) => side === "SHORT").length,
    insideRange: inside / minutes.length,
    fees: fills.reduce((sum, { fee }) => sum + fee, 0),
    funding: fills.reduce((sum, { fundingAmount }) => sum + fundingAmount, 0),
    bestGrid: best,
    withoutBestGrid: profit - best,
    gridResults: results,
  };
}

async function run(): Promise<void> {
  if (existsSync(RESULTS)) {
    throw new Error(`Study 9 has already run; its results are in ${RESULTS}`);
  }
  const summaries: RunSummary[] = [];
  const holding: Record<string, number> = {};
  const decisionCurves: number[][] = [];
  const gaps: Record<string, number> = {};
  for (const symbol of SYMBOLS) {
    const { candles, missing } = loadHistoryCandles(symbol, "USD_M_FUTURES", "1m", RANGE, CACHE);
    const days = aggregateCandles(candles, "1d");
    const warmup = days.findIndex(({ openTime }) => openTime.getTime() === TESTED_FROM);
    const minutes = candles.filter(({ openTime }) => openTime.getTime() >= TESTED_FROM);
    const funding = loadHistoryFunding(symbol, RANGE, minutes, CACHE);
    gaps[symbol] = missing.filter((time) => time >= TESTED_FROM).length;
    gaps[`${symbol} funding filled with 0`] = funding.missing.length;
    holding[symbol] = (100 * (minutes[minutes.length - 1].close - minutes[0].open)) / minutes[0].open;
    for (const [costs, multiple] of Object.entries(COSTS) as [keyof typeof COSTS, number][]) {
      for (const leverage of LEVERAGES) {
        const result = runBacktestEngine({
          candles: days,
          warmupCandles: warmup,
          strategy: createGridStrategy(),
          config: config(multiple),
          futures: {
            fundingRates: funding.rates,
            executionCandles: minutes,
            grid: { leverage, makerFeeRate: MAKER_FEE_RATE * multiple },
          },
        });
        const equity = result.equityCurve.map(({ equity: value }) => value);
        const summary = summarize(symbol, costs, leverage, minutes, result.grids ?? [], equity, result.fills);
        summaries.push(summary);
        if (costs === "double" && leverage === 1) {
          decisionCurves.push(equity);
        }
        console.log(
          `${symbol} ${costs} ${leverage}x: ${summary.profitPercent.toFixed(1)}%, worst drawdown ${(100 * summary.worstDrawdown).toFixed(1)}%, ${summary.grids} grids`,
        );
      }
    }
  }

  const combined = decisionCurves[0].map((value, index) => value + decisionCurves[1][index]);
  const decision = {
    profit: combined[combined.length - 1] - 2 * CAPITAL,
    worstDrawdown: worstDrawdown(combined),
  };
  const verdict = decision.profit < 0 ? "REJECTED" : "MAY GO TO A FORWARD TEST";
  writeFileSync(RESULTS, JSON.stringify({ ranAt: new Date().toISOString(), verdict, decision, holding, gaps, summaries }, null, 2));
  console.log(`\nBoth coins, double costs, 1x: ${decision.profit.toFixed(1)} USDT on 2,000, worst drawdown ${(100 * decision.worstDrawdown).toFixed(1)}%`);
  console.log(`Verdict: ${verdict}`);
  console.log(`Holding: ${Object.entries(holding).map(([symbol, value]) => `${symbol} ${value.toFixed(1)}%`).join(", ")}`);
  console.log(`Gaps: ${JSON.stringify(gaps)}`);
}

async function download(): Promise<void> {
  for (const symbol of SYMBOLS) {
    await downloadCandles(symbol, "USD_M_FUTURES", "1m", RANGE, CACHE);
    await downloadFunding(symbol, RANGE, CACHE);
    console.log(`${symbol}: downloaded`);
  }
}

const command = process.argv[2];
if (command === "download") {
  await download();
} else if (command === "run") {
  await run();
} else {
  console.log("Usage: grid-study.ts download|run");
}
