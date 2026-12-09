import { test } from "vitest";
import assert from "node:assert/strict";
import { recoverMissingCandles } from "../data-recovery.service.js";
import type { DataRecoveryDependencies } from "../data-recovery.service.js";

test("data recovery requests the right market and range", async () => {
  const latestOpenTime = new Date("2026-11-20T10:00:00.000Z");
  const recoveryEndTime = Date.parse("2026-11-20T12:30:00.000Z");
  let collectedParams:
    | Parameters<DataRecoveryDependencies["collectAndSaveHistoricalData"]>[0]
    | undefined;
  
  const dependencies: DataRecoveryDependencies = {
    findLatest: async (_symbol, _interval, marketType) => {
      assert.equal(marketType, "USD_M_FUTURES");
      return { openTime: latestOpenTime };
    },
    collectAndSaveHistoricalData: async (params) => {
      collectedParams = params;
      return {
        totalReceived: 0,
        totalValid: 0,
        totalSaved: 0,
        totalSkipped: 0
      };
    },
    now: () => recoveryEndTime
  };
  
  await recoverMissingCandles(
    {
      symbol: "SOLUSDT",
      interval: "1h",
      marketType: "USD_M_FUTURES"
    },
    dependencies
  );
  
  assert.ok(collectedParams);
  assert.equal(collectedParams.marketType, "USD_M_FUTURES");
  assert.equal(collectedParams.startTime, latestOpenTime.getTime() + 60 * 60 * 1000);
  assert.equal(collectedParams.endTime, recoveryEndTime);
  
  console.log("Data recovery market-type tests passed.");
});
