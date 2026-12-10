/**
 * What: Runs study 5 of docs/strategy-research.md: does funding pay for a two-sided position?
 * Why: The bar was fixed before the run. It only reads the database, and the older
 * funding that old-history-study.ts downloaded.
 *
 *   npx tsx src/backtesting/funding-carry-study.ts
 */
import { readFileSync } from "node:fs";
import { findFundingRatesByTimeRange, prisma } from "@trafind/database";
import { calculateMean, isFundingTime, TAKER_FEE_RATES } from "@trafind/trading-core";
import {
  calculateCarry,
  chooseByRecentFunding,
  chooseWithHindsight,
  type CarryConfig,
  type FundingEvent,
} from "./funding-carry.js";
import { percent, SYMBOLS } from "./study-tools.js";

const DAY_MS = 86_400_000;
const MAX_MISSING = 3;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const STORED_FROM = at("2024-11-01");
const [START, MIDDLE, END] = ["2024-12-10", "2025-12-10", "2026-12-10"].map(at);
const OLD_YEARS = [
  ["2021", "2021-01-01", "2022-01-01"],
  ["2022", "2022-01-01", "2023-01-01"],
  ["2023", "2023-01-01", "2024-01-01"],
  ["2024*", "2024-01-01", "2024-12-10"],
] as const;

const SLIPPAGE = 0.0005;
const NORMAL: CarryConfig = {
  costPerChange: TAKER_FEE_RATES.SPOT + TAKER_FEE_RATES.USD_M_FUTURES + 2 * SLIPPAGE,
  capital: 2,
  cashRate: 0.04,
};

type Choose = (history: FundingEvent[], start: number, end: number, config: CarryConfig) => boolean[];
const inside = (history: FundingEvent[], start: number, end: number) =>
  history.filter(([time]) => time >= start && time < end);
const alwaysOpen: Choose = (history, start, end) => inside(history, start, end).map(() => true);
const whenItPays: Choose = (history, start, end) =>
  chooseByRecentFunding(history.filter(([time]) => time < end), start);
const hindsight: Choose = (history, start, end, config) =>
  chooseWithHindsight(inside(history, start, end), end, config);

async function loadFunding(symbol: string): Promise<FundingEvent[]> {
  const file = new URL(`../../.study-cache/${symbol}.json`, import.meta.url);
  const old = (JSON.parse(readFileSync(file, "utf8")) as { funding: FundingEvent[] }).funding;
  const stored = await findFundingRatesByTimeRange(symbol, new Date(STORED_FROM), new Date(END));
  const history = [
    ...old.filter(([time]) => time < STORED_FROM),
    ...stored.map(({ fundingTime, fundingRate }): FundingEvent => [fundingTime.getTime(), Number(fundingRate)]),
  ].sort(([left], [right]) => left - right);

  const times = new Set(history.map(([time]) => time));
  let missing = 0;
  for (let time = at("2020-12-20"); time < END; time += DAY_MS / 24) {
    missing += isFundingTime(new Date(time)) && !times.has(time) ? 1 : 0;
  }
  if (missing > MAX_MISSING || times.size !== history.length) {
    throw new Error(`${symbol} misses ${missing} funding events, or has some twice`);
  }
  console.log(`${symbol}: ${inside(history, START, END).length} events in the two years, ${missing} missing since 2021`);
  return history;
}

function runCoin(history: FundingEvent[], choose: Choose, start: number, end: number, config: CarryConfig) {
  return calculateCarry(inside(history, start, end), choose(history, start, end, config), end, config);
}

/** Case A stays open over both years: it pays to open in the first and to close in the second. */
function runYears(history: FundingEvent[], choose: Choose, config: CarryConfig) {
  const oneYear = (start: number, end: number) => {
    const result = runCoin(history, choose, start, end, config);
    const saved = choose === alwaysOpen ? config.costPerChange / config.capital : 0;
    return { ...result, yearly: result.yearly + saved };
  };
  return [oneYear(START, MIDDLE), oneYear(MIDDLE, END)];
}

const show = (value: number) => percent(value * 100);

const histories: FundingEvent[][] = [];
try {
  for (const symbol of SYMBOLS) {
    histories.push(await loadFunding(symbol));
  }
} finally {
  await prisma.$disconnect();
}

const summarize = (choose: Choose, config: CarryConfig) => {
  const coins = histories.map((history) => runYears(history, choose, config));
  const years = [0, 1].map((year) => calculateMean(coins.map((coin) => coin[year].yearly)));
  return {
    coins,
    years,
    yearly: calculateMean(years),
    perCoin: coins.map((coin) => calculateMean(coin.map(({ yearly }) => yearly))),
    openShare: calculateMean(coins.flatMap((coin) => coin.map(({ openShare }) => openShare))),
    changes: coins.flat().reduce((sum, { changes }) => sum + changes, 0),
  };
};

const VARIANTS: Array<[string, CarryConfig]> = [
  ["double costs", { ...NORMAL, costPerChange: NORMAL.costPerChange * 2 }],
  ["cash earns 0%", { ...NORMAL, cashRate: 0 }],
  ["capital 1.5x", { ...NORMAL, capital: 1.5 }],
];
let goesOn = false;
for (const [name, choose] of [["A always open", alwaysOpen], ["B when it pays", whenItPays], ["C hindsight", hindsight]] as const) {
  const result = summarize(choose, NORMAL);
  const rules = [
    result.yearly >= 0.06,
    result.years.every((yearly) => yearly >= 0.04),
    result.perCoin.filter((yearly) => yearly > 0.04).length >= 3,
  ];
  if (choose !== hindsight) {
    goesOn ||= rules.every(Boolean);
  }
  console.log(`\n${name}: ${show(result.yearly)} a year on the capital, years ${result.years.map(show).join(" and ")}`);
  if (choose !== hindsight) {
    console.log(`  rules 1-3     ${rules.map((ok, index) => `${index + 1}:${ok ? "yes" : "NO"}`).join("  ")}`);
  }
  console.log(`  coins         ${SYMBOLS.map((symbol, index) => `${symbol.slice(0, 3)} ${show(result.perCoin[index])} (${result.coins[index].map(({ yearly }) => show(yearly)).join(", ")})`).join("  ")}`);
  console.log(`  open          ${show(result.openShare)} of the time, ${result.changes} openings and closings`);
  for (const [label, config] of VARIANTS) {
    console.log(`  ${label.padEnd(14)}${show(summarize(choose, config).yearly)}`);
  }
  console.log(`  older         ${OLD_YEARS.map(([label, start, end]) => `${label} ${show(calculateMean(histories.map((history) => runCoin(history, choose, at(start), at(end), NORMAL).yearly)))}`).join("  ")}`);
}
console.log(`\nResult: ${goesOn ? "THE IDEA GOES ON" : "CLOSED"}`);
