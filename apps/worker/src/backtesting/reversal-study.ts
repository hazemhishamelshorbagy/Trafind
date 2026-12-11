/**
 * What: Runs study 10 of docs/strategy-research.md: buy the Futures coins that fell most against
 * the others and sell those that rose most, ranked daily (A) or weekly (B).
 * Why: The rules were fixed before the run. It uses study 8's coins, data and code, so only
 * the signal differs. Results go to a local folder, and the run refuses to repeat.
 *
 *   npx tsx src/backtesting/reversal-study.ts run      once
 *   npx tsx src/backtesting/reversal-study.ts report
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { WEEKLY_LONG_SHORT, type WeeklyLongShortSettings } from "@trafind/trading-core";
import {
  BLOCK_STARTS,
  CAPITAL,
  correlation,
  costs,
  dayEnds,
  hold,
  judge,
  loadCoin,
  PERIODS,
  readUniverse,
  runBlock,
  summarize,
  toReturns,
  type PeriodName,
  type Summary,
} from "./long-short-study.js";

const CACHE = fileURLToPath(new URL("../../.study-cache/study-10/", import.meta.url));
const RESULT = `${CACHE}result.json`;

const REVERSAL = { ...WEEKLY_LONG_SHORT, reversal: true } as const;
export const CANDIDATES: Record<"A" | "B", WeeklyLongShortSettings> = {
  A: { ...REVERSAL, lookback: 1, daily: true },
  B: { ...REVERSAL, lookback: 7 },
};

export function neighboursOf(name: "A" | "B"): WeeklyLongShortSettings[] {
  const base = CANDIDATES[name];
  const lookbacks = name === "A" ? [2, 3] : [5, 10];
  return [
    ...lookbacks.map((lookback) => ({ ...base, lookback })),
    { ...base, hold: 3 },
    { ...base, hold: 5 },
  ];
}

function run() {
  if (existsSync(RESULT)) {
    throw new Error("Study 10 has already run once; use report");
  }
  const universe = readUniverse();
  const loaded = BLOCK_STARTS.map((date, block) => universe[date].map((symbol) => loadCoin(symbol, block)));
  const bitcoin = BLOCK_STARTS.map((_, block) => {
    const closes = new Map(loadCoin("BTCUSDT", block).daily.map(({ closeTime, close }) => [closeTime.getTime(), close]));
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
  // Study 8's candidate A, only to report how the two move together.
  const momentum = Object.fromEntries(
    (["long", "short"] as const).map((period) => [period, runPeriod(period, WEEKLY_LONG_SHORT, 2, true).curves!.flatMap(toReturns)]),
  ) as Record<PeriodName, number[]>;

  const output: Record<string, unknown> = {};
  for (const name of ["A", "B"] as const) {
    const settings = CANDIDATES[name];
    const periods = Object.fromEntries(
      (["long", "short"] as const).map((period) => {
        const double = runPeriod(period, settings, 2, true);
        return [
          period,
          {
            double,
            normal: runPeriod(period, settings, 1, false),
            free: runPeriod(period, settings, 0, false),
            withStudy8: correlation(double.curves!.flatMap(toReturns), momentum[period]),
          },
        ];
      }),
    );
    const neighbours = (periods.long.double as Summary).profit > 0 ? neighboursOf(name).map((neighbour) => runPeriod("long", neighbour, 2, false).profit) : null;
    output[name] = { periods, neighbours };
    console.log(name, "done");
  }
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(RESULT, JSON.stringify(output));
}

function report() {
  const results = JSON.parse(readFileSync(RESULT, "utf8")) as Record<
    string,
    { periods: Record<PeriodName, { double: Summary; normal: Summary; free: Summary; withStudy8: number }>; neighbours: number[] | null }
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
          `  ${period} ${cost.padEnd(6)} ${pct(s.profit).padStart(8)}  Sh ${s.sharpe.toFixed(2)}  dd ${pct(s.drawdown)}  worst week ${pct(s.worstWeek)}  corr ${s.bitcoinCorrelation.toFixed(2)}  ${s.trades} entries  win ${pct(s.winRate)}  long ${pct(s.longProfit)} short ${pct(s.shortProfit)} funding ${pct(s.funding)}  stops ${s.stops}  lose ${pct(s.losingShare)}  blocks ${s.blocks.map(pct).join(" ")}`,
        );
      }
      const s = periods[period].double;
      console.log(
        `  ${period} holding ${s.holdingBlocks.map(pct).join(" ")} Sh ${s.holdingSharpe.toFixed(2)} dd ${pct(s.holdingDrawdown)} | bitcoin Sh ${s.bitcoinSharpe.toFixed(2)} | best ${s.best[0]} ${s.best[1].toFixed(0)} worst ${s.worst[0]} ${s.worst[1].toFixed(0)} | with study 8 A ${periods[period].withStudy8.toFixed(2)}`,
      );
    }
    console.log(`  neighbours ${neighbours?.map(pct).join(" ") ?? "not run"}`);
  }
}

const [command] = process.argv.slice(2);
if (command === "run") {
  run();
} else if (command === "report") {
  report();
} else if (command !== undefined) {
  throw new Error("Use run or report");
}
