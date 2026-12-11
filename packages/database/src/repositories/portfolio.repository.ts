/**
 * What: Creates and reads paper portfolios and the per-coin paper accounts they run.
 * Why: Forward test 1 trades many coins at once; each coin keeps an ordinary paper account,
 * so fills, trades and equity use the same tables and commits as every other account.
 */
import { prisma } from "../client.js";
import {
  MarketType,
  PaperAccountStatus,
  PaperMarginMode,
  PaperTradeAction,
  type PortfolioIdea
} from "../generated/prisma/enums.js";

export interface CreatePortfolioInput {
  name: string;
  idea: PortfolioIdea;
  capitalPerCoin: number;
  startsAt: Date;
}

/** Creates the portfolio unless one with the name exists; returns the stored one. */
export async function createPortfolio(input: CreatePortfolioInput) {
  return prisma.portfolio.upsert({ where: { name: input.name }, create: input, update: {} });
}

/** Portfolios with a start date that are not stopped, oldest first. */
export function findPortfoliosToRun() {
  return prisma.portfolio.findMany({
    where: { startsAt: { not: null }, status: { in: [PaperAccountStatus.ACTIVE, PaperAccountStatus.PAUSED] } },
    orderBy: { createdAt: "asc" }
  });
}

export function findPortfolioAccounts(portfolioId: string) {
  return prisma.paperAccount.findMany({ where: { portfolioId }, orderBy: { createdAt: "asc" } });
}

export interface CreatePortfolioAccountInput {
  portfolioId: string;
  name: string;
  symbol: string;
  strategyName: string;
  initialCapital: number;
  feeRate: number;
  /** The candle before the first one to process. */
  lastProcessedOpenTime: Date;
  /** PAUSED keeps a contract the portfolio decided to skip. */
  status?: PaperAccountStatus;
}

/** A 1x isolated Futures account on hourly candles that belongs to a portfolio. */
export function createPortfolioAccount(input: CreatePortfolioAccountInput) {
  return prisma.paperAccount.create({
    data: {
      ...input,
      marketType: MarketType.USD_M_FUTURES,
      marginMode: PaperMarginMode.ISOLATED,
      leverage: 1,
      cash: input.initialCapital,
      equity: input.initialCapital,
      peakEquity: input.initialCapital,
      dailyStartingEquity: input.initialCapital,
      currentDay: input.lastProcessedOpenTime.toISOString().slice(0, 10)
    }
  });
}

/** Coins of portfolio accounts that hold a position or wait to fill one, which need data until closed. */
export async function findOpenPortfolioSymbols() {
  const rows = await prisma.paperAccount.findMany({
    where: {
      portfolioId: { not: null },
      OR: [{ assetQuantity: { not: 0 } }, { pendingAction: { not: null } }]
    },
    select: { symbol: true },
    distinct: ["symbol"]
  });
  return rows.map(({ symbol }) => symbol);
}

/** Orders filled by a portfolio's accounts in hours before `before`, oldest first; no funding. */
export function findPortfolioOrders(portfolioId: string, before: Date) {
  return prisma.paperTrade.findMany({
    where: {
      account: { portfolioId },
      action: { in: [PaperTradeAction.BUY, PaperTradeAction.SELL] },
      candleOpenTime: { lt: before }
    },
    select: { candleOpenTime: true, action: true, executionPrice: true, reason: true, account: { select: { symbol: true } } },
    orderBy: { candleOpenTime: "asc" }
  });
}

/** Portfolios with a start, oldest first, each with its accounts. */
export function listPortfoliosWithAccounts() {
  return prisma.portfolio.findMany({
    where: { startsAt: { not: null } },
    orderBy: { createdAt: "asc" },
    include: {
      accounts: {
        orderBy: { symbol: "asc" },
        select: {
          symbol: true,
          status: true,
          initialCapital: true,
          equity: true,
          assetQuantity: true,
          pendingAction: true,
          lastProcessedOpenTime: true
        }
      }
    }
  });
}
