import { test } from "vitest";
import assert from "node:assert/strict";
import { getTradingSymbols } from "../../config/trading-symbol.js";
import { DEFAULT_TRADING_SYMBOLS, getStrategy } from "@trafind/trading-core";
import {
  emaTrendPullbackStrategy,
} from "@trafind/trading-core";
import {
  assessHourlyCandleReadiness,
  checkPaperTradingDataReadiness,
  getHourlyReadinessWindow,
  isInitialHistoryComplete,
  recoverReadinessAfterRepair,
  setInitialHistoryComplete,
} from "../data-readiness.service.js";

test("paper trading waits for complete history and recovers after repair", async () => {
  const hourMs = 60 * 60 * 1000;
  const now = new Date("2026-11-20T12:30:00.000Z");
  const latestClosedOpen = new Date("2026-11-20T11:00:00.000Z");
  const warmupCandles = emaTrendPullbackStrategy.minimumCandles;
  
  function createOpenTimes(): Date[] {
    return Array.from({ length: warmupCandles }, (_, index) => {
      const offset = warmupCandles - index - 1;
      const openTime = latestClosedOpen.getTime() - offset * hourMs;
      return new Date(openTime);
    });
  }
  
  assert.equal(
    getStrategy(emaTrendPullbackStrategy.name).minimumCandles,
    warmupCandles,
  );
  assert.deepEqual(
    assessHourlyCandleReadiness([], warmupCandles, now),
    { ready: false, reason: "insufficient-history" },
  );
  
  const healthyOpenTimes = createOpenTimes();
  assert.deepEqual(
    assessHourlyCandleReadiness(healthyOpenTimes, warmupCandles, now),
    { ready: true },
  );
  
  const currentHourOpen = Math.floor(now.getTime() / hourMs) * hourMs;
  const openTimesIncludingUnfinishedCandle = Array.from(
    { length: warmupCandles },
    (_, index) =>
      new Date(
        currentHourOpen - (warmupCandles - index - 1) * hourMs,
      ),
  );
  assert.deepEqual(
    assessHourlyCandleReadiness(
      openTimesIncludingUnfinishedCandle,
      warmupCandles,
      now,
    ),
    { ready: false, reason: "stale-candles" },
  );
  
  const gapIndex = 10;
  const gapOpenTime = healthyOpenTimes[gapIndex];
  const brokenOpenTimes = healthyOpenTimes.map((openTime, index) =>
    index === gapIndex
      ? new Date(openTime.getTime() + hourMs)
      : openTime,
  );
  assert.deepEqual(
    assessHourlyCandleReadiness(brokenOpenTimes, warmupCandles, now),
    { ready: false, reason: "missing-candles" },
  );
  
  const readinessWindow = getHourlyReadinessWindow(now, warmupCandles);
  assert.ok(gapOpenTime.getTime() < now.getTime() - 24 * hourMs);
  assert.ok(gapOpenTime >= readinessWindow.startTime);
  assert.ok(gapOpenTime <= readinessWindow.endTime);
  
  async function verifyRecoveryAfterRepair(): Promise<void> {
    let repairCalls = 0;
    const recovered = await recoverReadinessAfterRepair(
      assessHourlyCandleReadiness(brokenOpenTimes, warmupCandles, now),
      async () => {
        repairCalls++;
        return { remaining: 0 };
      },
      async () =>
        assessHourlyCandleReadiness(healthyOpenTimes, warmupCandles, now),
    );
    assert.equal(repairCalls, 1);
    assert.deepEqual(recovered, { ready: true });
  }
  
  assert.deepEqual(
    assessHourlyCandleReadiness(
      createOpenTimes().map((time, index, times) =>
        index === times.length - 1
          ? new Date(time.getTime() - hourMs)
          : time,
      ),
      warmupCandles,
      now,
    ),
    { ready: false, reason: "stale-candles" },
  );
  
  assert.deepEqual(getTradingSymbols({}), [...DEFAULT_TRADING_SYMBOLS]);
  assert.deepEqual(getTradingSymbols({ SYMBOL: "SOLUSDT" }), ["SOLUSDT"]);
  assert.deepEqual(
    getTradingSymbols({ TRADING_SYMBOLS: "SOLUSDT,BTCUSDT" }),
    ["SOLUSDT", "BTCUSDT"],
  );
  assert.throws(() => getTradingSymbols({ TRADING_SYMBOLS: "" }), /no empty entries/);
  assert.throws(() => getTradingSymbols({ SYMBOL: " 	 " }), /no empty entries/);
  assert.throws(() => getTradingSymbols({ TRADING_SYMBOLS: "SOL/USDT" }), /Invalid trading symbol/);

  // Readiness is tracked per symbol; a symbol-less call resets every symbol.
  setInitialHistoryComplete(true);
  setInitialHistoryComplete(false, "BTCUSDT");
  assert.equal(isInitialHistoryComplete("SOLUSDT"), true);
  assert.equal(isInitialHistoryComplete("BTCUSDT"), false);
  assert.equal(isInitialHistoryComplete(), false);
  setInitialHistoryComplete(true, "BTCUSDT");
  assert.equal(isInitialHistoryComplete(), true);
  
  setInitialHistoryComplete(false);
  assert.equal(isInitialHistoryComplete(), false);
  
  async function verifyInitialHistoryGate(): Promise<void> {
    assert.deepEqual(
      await checkPaperTradingDataReadiness(
        "SOLUSDT",
        "SPOT",
        warmupCandles,
        now,
      ),
      {
        ready: false,
        reason: "initial-history-incomplete",
      },
    );
  
    await verifyRecoveryAfterRepair();
    setInitialHistoryComplete(true);
    assert.equal(isInitialHistoryComplete(), true);
  
    console.log("Data readiness tests passed.");
  }
  
  await verifyInitialHistoryGate();
});
