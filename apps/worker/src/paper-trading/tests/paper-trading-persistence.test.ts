import { test } from "vitest";
import assert from "node:assert/strict";
import {
  commitPaperCandle,
  pauseAllPaperTrading,
  prisma,
  rearmPaperAccountRisk
} from "@trafind/database";

test("paper-trading candle commits are atomic and risk locks persist", async () => {
  const candleOpenTime = new Date("2026-01-01T01:00:00.000Z");
  const accountId = "paper-risk-lock-test";
  let updateCount = 1;
  let failTradeWrite = false;
  let rearmAccount: {
    equity: number;
    lastProcessedOpenTime: Date | null;
  } | null = null;
  let stagedWrites: string[] = [];
  const committedWrites: string[] = [];
  let lastAccountUpdate: Record<string, unknown> | undefined;
  let lastRearmData: Record<string, unknown> | undefined;
  let accountUpdateCalls = 0;
  const paperAccountDelegate = prisma.paperAccount;
  const paperTradeDelegate = prisma.paperTrade;
  const paperEquitySnapshotDelegate = prisma.paperEquitySnapshot;
  const originalTransaction = prisma.$transaction;
  const originalAccountUpdateMany = paperAccountDelegate.updateMany;
  const originalAccountFindFirst = paperAccountDelegate.findFirst;
  const originalTradeCreateMany = paperTradeDelegate.createMany;
  const originalSnapshotCreate = paperEquitySnapshotDelegate.create;
  
  Object.defineProperty(prisma, "$transaction", {
    configurable: true,
    value: async (
      callback: (transaction: typeof prisma) => Promise<unknown>
    ): Promise<unknown> => {
      stagedWrites = [];
      const result = await callback(prisma);
      committedWrites.push(...stagedWrites);
      return result;
    }
  });
  
  Object.defineProperty(paperAccountDelegate, "updateMany", {
    configurable: true,
    value: async (
      args: Parameters<typeof paperAccountDelegate.updateMany>[0]
    ) => {
      accountUpdateCalls++;
      lastAccountUpdate = args.data as Record<string, unknown>;
      lastRearmData = args.where?.maxDrawdownLocked === true
        ? lastAccountUpdate
        : lastRearmData;
      if (updateCount === 1) {
        stagedWrites.push("account");
      }
      return { count: updateCount };
    }
  });
  
  Object.defineProperty(paperAccountDelegate, "findFirst", {
    configurable: true,
    value: async (
      _args: Parameters<typeof paperAccountDelegate.findFirst>[0]
    ) => rearmAccount
  });
  Object.defineProperty(paperTradeDelegate, "createMany", {
    configurable: true,
    value: async (
      _args: Parameters<typeof paperTradeDelegate.createMany>[0]
    ) => {
      stagedWrites.push("trades");
      if (failTradeWrite) {
        throw new Error("Simulated trade write failure");
      }
      return { count: 1 };
    }
  });
  Object.defineProperty(paperEquitySnapshotDelegate, "create", {
    configurable: true,
    value: async (
      _args: Parameters<typeof paperEquitySnapshotDelegate.create>[0]
    ) => {
      stagedWrites.push("snapshot");
      return {};
    }
  });
  
  const commitInput = {
    accountId,
    expectedStatus: "ACTIVE" as const,
    expectedLastProcessedOpenTime: null,
    expectedMaxDrawdownLocked: false,
    candleOpenTime,
    accountUpdate: {
      equity: 900,
      maxDrawdownLocked: true
    },
    trades: [
      {
        accountId,
        candleOpenTime,
        action: "SELL" as const,
        executionPrice: 90,
        quantity: 1,
        fee: 0.09,
        fundingAmount: 0,
        realizedPnl: -10.09,
        reason: "MAX_DRAWDOWN_LIMIT"
      }
    ],
    equitySnapshot: {
      accountId,
      candleOpenTime,
      cash: 900,
      assetQuantity: 0,
      markPrice: 90,
      equity: 900,
      realizedPnl: -100,
      unrealizedPnl: 0
    }
  };
  
  assert.equal(await commitPaperCandle(commitInput), true);
  assert.deepEqual(committedWrites, ["account", "trades", "snapshot"]);
  assert.equal(lastAccountUpdate?.maxDrawdownLocked, true);
  
  updateCount = 0;
  const accountCallsBeforeStaleCommit = accountUpdateCalls;
  assert.equal(await commitPaperCandle(commitInput), false);
  assert.equal(accountUpdateCalls, accountCallsBeforeStaleCommit + 1);
  assert.deepEqual(committedWrites, ["account", "trades", "snapshot"]);
  
  updateCount = 1;
  failTradeWrite = true;
  await assert.rejects(
    commitPaperCandle(commitInput),
    /Simulated trade write failure/
  );
  assert.deepEqual(committedWrites, ["account", "trades", "snapshot"]);
  failTradeWrite = false;
  assert.equal(await commitPaperCandle(commitInput), true);
  assert.deepEqual(committedWrites, [
    "account",
    "trades",
    "snapshot",
    "account",
    "trades",
    "snapshot"
  ]);
  
  // A skipped order is saved in the same transaction, after the snapshot.
  const skippedDelegate = prisma.paperSkippedOrder;
  const originalSkippedCreate = skippedDelegate.create;
  let savedSkip: unknown;
  Object.defineProperty(skippedDelegate, "create", {
    configurable: true,
    value: async (args: Parameters<typeof skippedDelegate.create>[0]) => {
      stagedWrites.push("skipped");
      savedSkip = args.data;
      return {};
    }
  });
  const skippedOrder = {
    accountId,
    candleOpenTime,
    action: "BUY" as const,
    code: "RISK_LOCK",
    signalReason: "Breakout",
    signalOpenTime: null
  };
  committedWrites.length = 0;
  assert.equal(await commitPaperCandle({ ...commitInput, skippedOrder }), true);
  assert.deepEqual(committedWrites, ["account", "trades", "snapshot", "skipped"]);
  assert.deepEqual(savedSkip, skippedOrder);
  Object.defineProperty(skippedDelegate, "create", { configurable: true, value: originalSkippedCreate });

  rearmAccount = {
    equity: 875,
    lastProcessedOpenTime: candleOpenTime
  };
  assert.equal(await rearmPaperAccountRisk(accountId), true);
  assert.equal(lastRearmData?.maxDrawdownLocked, false);
  assert.equal(lastRearmData?.peakEquity, 875);
  assert.equal(lastRearmData?.dailyStartingEquity, 875);
  assert.equal(
    lastRearmData?.currentDay,
    new Date().toISOString().slice(0, 10)
  );
  
  rearmAccount = null;
  const accountCallsBeforeOpenPosition = accountUpdateCalls;
  assert.equal(await rearmPaperAccountRisk(accountId), false);
  assert.equal(accountUpdateCalls, accountCallsBeforeOpenPosition);
  
  Object.defineProperty(prisma, "$transaction", {
    configurable: true,
    value: originalTransaction
  });
  Object.defineProperty(paperAccountDelegate, "updateMany", {
    configurable: true,
    value: originalAccountUpdateMany
  });
  Object.defineProperty(paperAccountDelegate, "findFirst", {
    configurable: true,
    value: originalAccountFindFirst
  });
  Object.defineProperty(paperTradeDelegate, "createMany", {
    configurable: true,
    value: originalTradeCreateMany
  });
  Object.defineProperty(paperEquitySnapshotDelegate, "create", {
    configurable: true,
    value: originalSnapshotCreate
  });
  console.log("Paper trading persistence tests passed.");
});

test("pausing everything pauses running accounts outside portfolios and every portfolio", async () => {
  const wheres: Record<string, unknown> = {};
  const accounts = prisma.paperAccount;
  const portfolios = prisma.portfolio;
  const originals = {
    transaction: prisma.$transaction,
    accounts: accounts.updateMany,
    portfolios: portfolios.updateMany
  };
  Object.defineProperty(prisma, "$transaction", {
    configurable: true,
    value: (callback: (transaction: typeof prisma) => Promise<unknown>) => callback(prisma)
  });
  Object.defineProperty(accounts, "updateMany", {
    configurable: true,
    value: async (args: Parameters<typeof accounts.updateMany>[0]) => {
      wheres.accounts = { where: args.where, data: args.data };
      return { count: 3 };
    }
  });
  Object.defineProperty(portfolios, "updateMany", {
    configurable: true,
    value: async (args: Parameters<typeof portfolios.updateMany>[0]) => {
      wheres.portfolios = { where: args.where, data: args.data };
      return { count: 1 };
    }
  });
  try {
    assert.deepEqual(await pauseAllPaperTrading(), { accounts: 3, portfolios: 1 });
    assert.deepEqual(wheres, {
      accounts: { where: { status: "ACTIVE", portfolioId: null }, data: { status: "PAUSED" } },
      portfolios: { where: { status: "ACTIVE" }, data: { status: "PAUSED" } }
    });
  } finally {
    Object.defineProperty(prisma, "$transaction", { configurable: true, value: originals.transaction });
    Object.defineProperty(accounts, "updateMany", { configurable: true, value: originals.accounts });
    Object.defineProperty(portfolios, "updateMany", { configurable: true, value: originals.portfolios });
  }
});
