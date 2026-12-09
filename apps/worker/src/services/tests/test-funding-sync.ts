/**
 * What: Manual check of funding sync against live Binance and a real database.
 * Why: Confirms pagination, duplicate handling, and hole repair end to end.
 * Deletes one stored SOLUSDT event and restores it: use a test database only.
 */
import assert from "node:assert/strict";
import { findFundingRatesByTimeRange, prisma } from "@trafind/database";
import { getBinanceFundingRates } from "../../clients/binance-funding.client.js";
import { createFundingRateSync } from "../funding-rate.service.js";

async function main() {
  const sync = createFundingRateSync();
  for (const symbol of ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT"]) {
    console.log(symbol, await sync(symbol));
  }

  const again = await sync("SOLUSDT");
  assert.equal(again.mode, "incremental");
  assert.equal(again.saved, 0);

  const rows = await findFundingRatesByTimeRange("SOLUSDT", new Date(0), new Date());
  const removed = rows[Math.floor(rows.length / 2)];
  await prisma.fundingRate.delete({ where: { id: removed.id } });
  assert.equal((await sync("SOLUSDT")).gaps.length, 1);

  const repaired = await createFundingRateSync()("SOLUSDT");
  assert.equal(repaired.saved, 1);
  assert.equal(repaired.gaps.length, 0);

  const latest = rows[rows.length - 1];
  assert.equal(
    (await getBinanceFundingRates("SOLUSDT", latest.fundingTime, latest.fundingTime)).get(
      latest.fundingTime.getTime()
    ),
    latest.fundingRate.toNumber()
  );
  console.log("Funding sync checks passed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
