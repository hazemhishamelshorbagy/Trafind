/**
 * What: Runs study 11 of docs/strategy-research.md: study 5's funding carry calculation on
 * study 8's twenty coins per block.
 * Why: The rules were fixed before the run. It reuses study 5's code and study 8's data, so only
 * the coins differ. Results go to a local folder, and the run refuses to repeat.
 *
 *   npx tsx src/backtesting/carry-universe-study.ts spot     which coins Binance sells on Spot
 *   npx tsx src/backtesting/carry-universe-study.ts run      once
 *   npx tsx src/backtesting/carry-universe-study.ts report
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { calculateMean, TAKER_FEE_RATES } from "@trafind/trading-core";
import {
  calculateCarry,
  chooseByRecentFunding,
  chooseWithHindsight,
  type CarryConfig,
  type FundingEvent,
} from "./funding-carry.js";
import { BLOCK_STARTS, loadCoin, PERIODS, readUniverse } from "./long-short-study.js";
import { fetchArchive, inParallel } from "./study-history.js";

const CACHE = fileURLToPath(new URL("../../.study-cache/study-11/", import.meta.url));
const SPOT = `${CACHE}spot.json`;
const RESULT = `${CACHE}result.json`;
const DAY_MS = 86_400_000;
const YEAR_MS = 365 * DAY_MS;

const SLIPPAGE = 0.0005;
export const NORMAL: CarryConfig = {
  costPerChange: TAKER_FEE_RATES.SPOT + TAKER_FEE_RATES.USD_M_FUTURES + 2 * SLIPPAGE,
  capital: 2,
  cashRate: 0.04,
};

export const blockRange = (block: number) => ({
  start: Date.parse(BLOCK_STARTS[block]),
  end: Date.parse(block === 3 ? "2024-12-10" : (BLOCK_STARTS[block + 1] ?? "2026-12-10")),
});

/** The Spot names a Futures contract may trade under. */
export const spotNames = (symbol: string) => [symbol, ...(symbol.startsWith("1000") ? [symbol.slice(4)] : [])];

async function hasSpotDay(name: string, day: number) {
  const date = new Date(day).toISOString().slice(0, 10);
  return (await fetchArchive(`spot/daily/klines/${name}/1d/${name}-1d-${date}.zip`)) !== null;
}

/** For each block, each coin's Spot name, or null when Binance did not sell it on Spot then. */
async function findSpot() {
  const universe = readUniverse();
  const found: Record<string, Record<string, string | null>> = {};
  for (let block = 0; block < BLOCK_STARTS.length; block++) {
    const { start, end } = blockRange(block);
    const names = await inParallel(universe[BLOCK_STARTS[block]], async (symbol) => {
      for (const name of spotNames(symbol)) {
        if ((await hasSpotDay(name, start)) && (await hasSpotDay(name, end - DAY_MS))) {
          return name;
        }
      }
      return null;
    }, 4);
    found[BLOCK_STARTS[block]] = Object.fromEntries(universe[BLOCK_STARTS[block]].map((symbol, index) => [symbol, names[index]]));
    console.log(BLOCK_STARTS[block], "no Spot:", universe[BLOCK_STARTS[block]].filter((_, index) => !names[index]).join(" ") || "none");
  }
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(SPOT, JSON.stringify(found, null, 1));
}

type Choose = "always" | "pays" | "hindsight";

/**
 * One coin's profit in a block, as a share of its capital: the carry while its history lasts,
 * then cash interest until the block ends.
 */
export function coinProfit(
  history: FundingEvent[],
  start: number,
  coinEnd: number,
  blockEnd: number,
  choose: Choose,
  config: CarryConfig,
) {
  const inside = history.filter(([time]) => time >= start && time < coinEnd);
  const idle = config.cashRate * ((blockEnd - coinEnd) / YEAR_MS);
  if (inside.length === 0) {
    return { profit: config.cashRate * ((blockEnd - start) / YEAR_MS), openShare: 0 };
  }
  const choices =
    choose === "always"
      ? inside.map(() => true)
      : choose === "pays"
        ? chooseByRecentFunding(history.filter(([time]) => time < coinEnd), start)
        : chooseWithHindsight(inside, coinEnd, config);
  const { yearly, openShare } = calculateCarry(inside, choices, coinEnd, config);
  // calculateCarry measures from the first event, which is at or just after the start.
  return { profit: yearly * ((coinEnd - inside[0][0]) / YEAR_MS) + idle, openShare };
}

interface CoinResult {
  symbol: string;
  yearly: number;
  openShare: number;
}

function runBlock(block: number, spot: Record<string, string | null>, choose: Choose, config: CarryConfig) {
  const { start, end } = blockRange(block);
  const coins: CoinResult[] = [];
  for (const [symbol, name] of Object.entries(spot)) {
    if (!name) {
      continue;
    }
    const coin = loadCoin(symbol, block);
    const history = [...coin.funding.entries()].sort(([a], [b]) => a - b) as FundingEvent[];
    const last = coin.hourly.at(-1);
    const coinEnd = Math.min(end, last ? last.closeTime.getTime() + 1 : start);
    const { profit, openShare } = coinProfit(history, start, Math.max(start, coinEnd), end, choose, config);
    coins.push({ symbol, yearly: profit * (YEAR_MS / (end - start)), openShare });
  }
  return { yearly: calculateMean(coins.map(({ yearly }) => yearly)), coins };
}

function run() {
  if (existsSync(RESULT)) {
    throw new Error("Study 11 has already run once; use report");
  }
  const spot = JSON.parse(readFileSync(SPOT, "utf8")) as Record<string, Record<string, string | null>>;
  const configs: Record<string, CarryConfig> = {
    normal: NORMAL,
    double: { ...NORMAL, costPerChange: NORMAL.costPerChange * 2 },
    noCash: { ...NORMAL, cashRate: 0 },
  };
  const output: Record<string, Record<string, ReturnType<typeof runBlock>[]>> = {};
  for (const choose of ["always", "pays", "hindsight"] as const) {
    output[choose] = Object.fromEntries(
      Object.entries(configs).map(([name, config]) => [
        name,
        BLOCK_STARTS.map((date, block) => runBlock(block, spot[date], choose, config)),
      ]),
    );
    console.log(choose, "done");
  }
  writeFileSync(RESULT, JSON.stringify(output));
}

function report() {
  const results = JSON.parse(readFileSync(RESULT, "utf8")) as Record<string, Record<string, ReturnType<typeof runBlock>[]>>;
  const spot = JSON.parse(readFileSync(SPOT, "utf8")) as Record<string, Record<string, string | null>>;
  const pct = (value: number) => `${(100 * value).toFixed(1)}%`;
  for (const date of BLOCK_STARTS) {
    const missing = Object.entries(spot[date]).filter(([, name]) => !name).map(([symbol]) => symbol);
    console.log(`${date} counted ${20 - missing.length}, no Spot: ${missing.join(" ") || "none"}`);
  }
  let goesOn = false;
  for (const [choose, label] of [["always", "A always open"], ["pays", "B when it pays"], ["hindsight", "C hindsight"]] as const) {
    const blocks = results[choose].normal;
    const short = PERIODS.short.map((block) => blocks[block]);
    const twoYears = calculateMean(short.map(({ yearly }) => yearly));
    const coinYears = short.flatMap(({ coins }) => coins);
    const rules = [
      twoYears >= 0.06,
      short.filter(({ yearly }) => yearly >= 0.04).length >= 3,
      coinYears.filter(({ yearly }) => yearly > 0.04).length >= coinYears.length / 2,
    ];
    if (choose !== "hindsight") {
      goesOn ||= rules.every(Boolean);
    }
    console.log(`\n${label}: ${pct(twoYears)} a year over the two years, half-years ${short.map(({ yearly }) => pct(yearly)).join(" ")}`);
    if (choose !== "hindsight") {
      console.log(`  rules ${rules.map((ok, index) => `${index + 1}:${ok ? "yes" : "NO"}`).join("  ")}  (${coinYears.filter(({ yearly }) => yearly > 0.04).length} of ${coinYears.length} coin half-years above 4%)`);
    }
    for (const variant of ["double", "noCash"] as const) {
      console.log(`  ${variant.padEnd(7)} ${PERIODS.short.map((block) => pct(results[choose][variant][block].yearly)).join(" ")}  mean ${pct(calculateMean(PERIODS.short.map((block) => results[choose][variant][block].yearly)))}`);
    }
    console.log(`  long term ${PERIODS.long.map((block) => `${BLOCK_STARTS[block].slice(0, 4)} ${pct(blocks[block].yearly)}`).join("  ")}`);
    console.log(`  open ${pct(calculateMean(coinYears.map(({ openShare }) => openShare)))} of the time in the deciding period`);
    const ranked = [...coinYears].sort((a, b) => b.yearly - a.yearly);
    console.log(`  best ${ranked.slice(0, 3).map(({ symbol, yearly }) => `${symbol} ${pct(yearly)}`).join(", ")}; worst ${ranked.slice(-3).map(({ symbol, yearly }) => `${symbol} ${pct(yearly)}`).join(", ")}`);
  }
  console.log(`\nResult: ${goesOn ? "THE IDEA GOES ON" : "CLOSED"}`);
}

const [command] = process.argv.slice(2);
if (command === "spot") {
  await findSpot();
} else if (command === "run") {
  run();
} else if (command === "report") {
  report();
} else if (command !== undefined) {
  throw new Error("Use spot, run or report");
}
