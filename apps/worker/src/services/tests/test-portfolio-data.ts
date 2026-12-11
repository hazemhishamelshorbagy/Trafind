/**
 * What: Runs one cycle of forward test 1's data collection against the real database and
 * Binance, then prints what is stored: contracts, the chosen coins, and candles and funding.
 * Why: A manual check (needs PostgreSQL and the network), so it is not a Vitest suite.
 * Run: pnpm --filter @trafind/worker exec tsx src/services/tests/test-portfolio-data.ts
 */
import { prisma } from "@trafind/database";
import { createPortfolioDataSync } from "../portfolio-data.service.js";

const HOUR = 3_600_000;
const started = Date.now();
const report = await createPortfolioDataSync()();
console.log(`cycle took ${((Date.now() - started) / 1000).toFixed(0)}s`);
console.log("new contracts:", report.newContracts.length);
console.log("chosen at:", report.universeChosenAt?.toISOString() ?? "earlier");
console.log("coins:", report.universe.join(" "));
console.log("listings followed:", report.symbols.filter((symbol) => !report.universe.includes(symbol)).join(" ") || "none");
console.log("failures:", report.failures.map(({ symbol, step, error }) => `${symbol}:${step} ${String(error)}`));
console.log("missing after repair:", report.missing);

const contracts = await prisma.futuresContract.groupBy({ by: ["underlyingType"], _count: true });
console.log("contracts by label:", Object.fromEntries(contracts.map(({ underlyingType, _count }) => [underlyingType, _count])));

const lastHour = Math.floor(Date.now() / HOUR) * HOUR - HOUR;
for (const symbol of report.symbols) {
  const [hourly, daily, funding] = await Promise.all([
    prisma.candle.aggregate({ where: { symbol, marketType: "USD_M_FUTURES", interval: "H1" }, _count: true, _min: { openTime: true }, _max: { openTime: true } }),
    prisma.candle.count({ where: { symbol, marketType: "USD_M_FUTURES", interval: "D1" } }),
    prisma.fundingRate.count({ where: { symbol } }),
  ]);
  const first = hourly._min.openTime?.getTime() ?? 0;
  const expected = first ? (lastHour - first) / HOUR + 1 : 0;
  const upToDate = hourly._max.openTime?.getTime() === lastHour;
  console.log(
    `${symbol.padEnd(16)} 1h ${String(hourly._count).padStart(6)} of ${String(expected).padStart(6)} from ${new Date(first).toISOString().slice(0, 10)} ${upToDate ? "up to date" : "BEHIND"}  1d ${String(daily).padStart(5)}  funding ${funding}`,
  );
}
await prisma.$disconnect();
