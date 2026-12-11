import { prisma } from "../client.js";
import {
  CandleInterval,
  MarketType,
  PaperMarginMode,
  PaperAccountStatus
} from "../generated/prisma/enums.js";
import type { Prisma } from "../generated/prisma/client.js";

export interface CreatePaperAccountInput {
  name: string;
  /** Defaults to the schema's SOLUSDT. */
  symbol?: string;
  marketType: MarketType;
  initialCapital: number;
  strategyName?: string;
  /** Candles the strategy decides on; defaults to the schema's H1. */
  interval?: CandleInterval;
  /** Defaults to the schema's Spot fee. */
  feeRate?: number;
}

export function createPaperAccount(input: CreatePaperAccountInput) {
  return prisma.paperAccount.create({
    data: {
      ...input,
      strategyName: input.strategyName ?? "EMA Trend Pullback",
      marginMode: input.marketType === MarketType.USD_M_FUTURES
        ? PaperMarginMode.ISOLATED
        : null,
      cash: input.initialCapital,
      equity: input.initialCapital,
      peakEquity: input.initialCapital,
      dailyStartingEquity: input.initialCapital,
      currentDay: new Date().toISOString().slice(0, 10)
    }
  });
}

/** Accounts people opened; a portfolio's accounts are read with their portfolio. */
export function listPaperAccounts() {
  return prisma.paperAccount.findMany({
    where: { portfolioId: null },
    orderBy: { createdAt: "desc" }
  });
}

export function findPaperAccount(id: string) {
  return prisma.paperAccount.findUnique({
    where: { id },
    include: {
      trades: {
        orderBy: { createdAt: "desc" },
        take: 100
      }
    }
  });
}

export function findPaperAccountsToProcess(
  marketType?: MarketType,
  symbol?: string
) {
  return prisma.paperAccount.findMany({
    where: {
      OR: [
        { status: PaperAccountStatus.ACTIVE },
        {
          status: PaperAccountStatus.PAUSED,
          // A short position is negative.
          assetQuantity: { not: 0 }
        }
      ],
      ...(marketType ? { marketType } : {}),
      ...(symbol ? { symbol } : {}),
      // A portfolio runs its own accounts.
      portfolioId: null
    },
    orderBy: { createdAt: "asc" }
  });
}

export function findActivePaperAccounts(
  marketType?: MarketType,
  symbol?: string
) {
  return prisma.paperAccount.findMany({
    where: {
      status: PaperAccountStatus.ACTIVE,
      ...(marketType ? { marketType } : {}),
      ...(symbol ? { symbol } : {})
    },
    orderBy: { createdAt: "asc" }
  });
}

export async function setPaperAccountStatus(
  id: string,
  status: PaperAccountStatus
) {
  const result = await prisma.paperAccount.updateMany({
    where: { id },
    data: { status }
  });

  return result.count === 1;
}

/**
 * Pauses every running paper account and portfolio at once. Positions stay open and their
 * stops and risk exits keep running; only new strategy orders stop.
 */
export async function pauseAllPaperTrading() {
  return prisma.$transaction(async (transaction) => {
    const accounts = await transaction.paperAccount.updateMany({
      where: { status: PaperAccountStatus.ACTIVE, portfolioId: null },
      data: { status: PaperAccountStatus.PAUSED }
    });
    const portfolios = await transaction.portfolio.updateMany({
      where: { status: PaperAccountStatus.ACTIVE },
      data: { status: PaperAccountStatus.PAUSED }
    });
    return { accounts: accounts.count, portfolios: portfolios.count };
  });
}

export async function setPortfolioStatus(id: string, status: PaperAccountStatus) {
  const result = await prisma.portfolio.updateMany({ where: { id }, data: { status } });
  return result.count === 1;
}

/** The newest skipped orders, with their account's name and symbol. */
export async function listRecentSkippedOrders(limit: number) {
  return prisma.paperSkippedOrder.findMany({
    orderBy: [{ candleOpenTime: "desc" }, { createdAt: "desc" }],
    take: limit,
    include: { account: { select: { name: true, symbol: true, marketType: true } } }
  });
}

export async function rearmPaperAccountRisk(id: string) {
  return prisma.$transaction(async (transaction) => {
    const account = await transaction.paperAccount.findFirst({
      where: {
        id,
        maxDrawdownLocked: true,
        assetQuantity: 0
      },
      select: {
        equity: true,
        lastProcessedOpenTime: true
      }
    });

    if (!account) {
      return false;
    }

    const result = await transaction.paperAccount.updateMany({
      where: {
        id,
        maxDrawdownLocked: true,
        assetQuantity: 0,
        lastProcessedOpenTime: account.lastProcessedOpenTime
      },
      data: {
        maxDrawdownLocked: false,
        peakEquity: account.equity,
        dailyStartingEquity: account.equity,
        currentDay: new Date().toISOString().slice(0, 10)
      }
    });

    return result.count === 1;
  });
}

export async function commitPaperCandle(
  input: {
    accountId: string;
    expectedStatus: PaperAccountStatus;
    expectedLastProcessedOpenTime: Date | null;
    expectedMaxDrawdownLocked: boolean;
    candleOpenTime: Date;
    accountUpdate: Prisma.PaperAccountUpdateManyMutationInput;
    trades: Prisma.PaperTradeCreateManyInput[];
    equitySnapshot: Prisma.PaperEquitySnapshotUncheckedCreateInput;
    skippedOrder?: Prisma.PaperSkippedOrderCreateManyInput | null;
  }
) {
  return prisma.$transaction(async (transaction) => {
    const result = await transaction.paperAccount.updateMany({
      where: {
        id: input.accountId,
        status: input.expectedStatus,
        lastProcessedOpenTime: input.expectedLastProcessedOpenTime,
        maxDrawdownLocked: input.expectedMaxDrawdownLocked
      },
      data: {
        ...input.accountUpdate,
        lastProcessedOpenTime: input.candleOpenTime
      }
    });

    if (result.count !== 1) {
      return false;
    }

    if (input.trades.length > 0) {
      await transaction.paperTrade.createMany({
        data: input.trades
      });
    }

    await transaction.paperEquitySnapshot.create({
      data: input.equitySnapshot
    });

    if (input.skippedOrder) {
      await transaction.paperSkippedOrder.create({
        data: input.skippedOrder
      });
    }

    return true;
  });
}

/**
 * Profit of the position that `closingAction` closed on `closedAt`, after both fees
 * and all funding. Null if its opening trade is not stored.
 */
export async function findClosedPositionProfit(
  accountId: string,
  closingAction: "BUY" | "SELL",
  closedAt: Date
): Promise<number | null> {
  // One position at a time, so the latest opposite trade opened it.
  const entry = await prisma.paperTrade.findFirst({
    where: {
      accountId,
      action: closingAction === "SELL" ? "BUY" : "SELL",
      candleOpenTime: { lte: closedAt }
    },
    orderBy: { candleOpenTime: "desc" },
    select: { candleOpenTime: true }
  });
  if (!entry) {
    return null;
  }

  const { _sum } = await prisma.paperTrade.aggregate({
    where: {
      accountId,
      candleOpenTime: { gte: entry.candleOpenTime, lte: closedAt }
    },
    _sum: { realizedPnl: true }
  });
  return _sum.realizedPnl === null ? null : Number(_sum.realizedPnl);
}

/** Equity after the last candle that opened at or before `time`, or null if there is none. */
export async function findPaperEquityAt(accountId: string, time: Date): Promise<number | null> {
  const snapshot = await prisma.paperEquitySnapshot.findFirst({
    where: { accountId, candleOpenTime: { lte: time } },
    orderBy: { candleOpenTime: "desc" },
    select: { equity: true }
  });
  return snapshot && Number(snapshot.equity);
}

export function listRecentPaperTrades(limit = 10) {
  return prisma.paperTrade.findMany({
    orderBy: [
      { createdAt: "desc" },
      { id: "desc" }
    ],
    take: limit,
    select: {
      id: true,
      candleOpenTime: true,
      action: true,
      executionPrice: true,
      quantity: true,
      fee: true,
      fundingAmount: true,
      realizedPnl: true,
      reason: true,
      createdAt: true,
      account: {
        select: {
          name: true,
          symbol: true,
          marketType: true
        }
      }
    }
  });
}