/**
 * What: Lists the forward-test portfolios with their progress and each coin's account.
 * Why: Felix's room shows forward test 1 apart from the accounts people open. Progress is
 * stored fact and never decides; the archive replay does (docs/strategy-research.md).
 */
import type { RequestHandler } from "express";
import { listPortfoliosWithAccounts } from "@trafind/database";
import { summarizeForwardTest } from "@trafind/trading-core";

type StoredPortfolio = Awaited<ReturnType<typeof listPortfoliosWithAccounts>>[number];

export function serializePortfolio(portfolio: StoredPortfolio, now: Date) {
  const accounts = portfolio.accounts.map((account) => ({
    symbol: account.symbol,
    status: account.status,
    initialCapital: Number(account.initialCapital),
    equity: Number(account.equity),
    assetQuantity: Number(account.assetQuantity),
    pendingAction: account.pendingAction,
    lastProcessedOpenTime: account.lastProcessedOpenTime
  }));
  const progress = summarizeForwardTest(
    {
      name: portfolio.name,
      idea: portfolio.idea,
      startsAt: portfolio.startsAt!,
      capitalPerCoin: Number(portfolio.capitalPerCoin)
    },
    accounts,
    now
  );
  const running = accounts.filter(({ status }) => status === "ACTIVE");
  return {
    ...progress,
    id: portfolio.id,
    status: portfolio.status.toLowerCase(),
    /** The newest hour every running account has handled. */
    processedThrough: running.length
      ? new Date(Math.min(...running.map(({ lastProcessedOpenTime }) => lastProcessedOpenTime?.getTime() ?? 0)))
      : null,
    coins: accounts.map(({ symbol, status, initialCapital, equity, assetQuantity, pendingAction }) => ({
      symbol,
      status: status.toLowerCase(),
      side: assetQuantity > 0 ? "long" : assetQuantity < 0 ? "short" : "none",
      waiting: pendingAction !== null,
      profit: equity - initialCapital
    }))
  };
}

export const getPortfolios: RequestHandler = async (_req, res, next) => {
  try {
    const now = new Date();
    const portfolios = await listPortfoliosWithAccounts();
    res.status(200).json({ success: true, data: portfolios.map((portfolio) => serializePortfolio(portfolio, now)) });
  } catch (error) {
    next(error);
  }
};
