import type { RequestHandler } from "express";
import {
  createPaperAccount as createPaperAccountRecord,
  findPaperAccount,
  listPaperAccounts,
  listRecentPaperTrades,
  PaperAccountStatus,
  rearmPaperAccountRisk,
  setPaperAccountStatus
} from "@trafind/database";
import { projectPaperAccountMetrics } from "@trafind/trading-core";
import { loadAccountCheck } from "../services/account-check.js";
import {
  createPaperAccountSchema,
  paperAccountIdSchema,
  paperAccountStatusSchema
} from "../schemas/paper-trading.schema.js";
import { fromStoredInterval, getStrategy, TAKER_FEE_RATES, toStoredInterval } from "@trafind/trading-core";
type AccountSummary = Awaited<ReturnType<typeof listPaperAccounts>>[number];
type AccountDetail = NonNullable<Awaited<ReturnType<typeof findPaperAccount>>>;

function serializeAccount(account: AccountSummary | AccountDetail) {
  const accountMetrics = projectPaperAccountMetrics({
    status: account.status,
    equity: Number(account.equity),
    peakEquity: Number(account.peakEquity),
    dailyStartingEquity: Number(account.dailyStartingEquity),
    maxDrawdownLocked: account.maxDrawdownLocked,
    assetQuantity: Number(account.assetQuantity),
    averageEntryPrice: account.averageEntryPrice === null
      ? null
      : Number(account.averageEntryPrice),
    lastMarkPrice: account.lastMarkPrice === null
      ? null
      : Number(account.lastMarkPrice),
  });
  const result = {
    id: account.id,
    name: account.name,
    symbol: account.symbol,
    marketType: account.marketType === "SPOT" ? "spot" : "usdm",
    interval: fromStoredInterval(account.interval),
    strategyName: account.strategyName,
    status: accountMetrics.status,
    maxDrawdownLocked: account.maxDrawdownLocked,
    marginMode: account.marginMode?.toLowerCase() ?? null,
    leverage: account.leverage,
    initialCapital: Number(account.initialCapital),
    cash: Number(account.cash),
    assetQuantity: Number(account.assetQuantity),
    averageEntryPrice: account.averageEntryPrice === null
      ? null
      : Number(account.averageEntryPrice),
    stopLossPrice: account.stopLossPrice === null
      ? null
      : Number(account.stopLossPrice),
    isolatedMargin: Number(account.isolatedMargin),
    realizedPnl: Number(account.realizedPnl),
    equity: Number(account.equity),
    unrealizedPnl: accountMetrics.unrealizedPnl,
    lastMarkPrice: account.lastMarkPrice === null
      ? null
      : Number(account.lastMarkPrice),
    lastProcessedOpenTime: account.lastProcessedOpenTime?.toISOString() ?? null,
    position: accountMetrics.position,
    risk: accountMetrics.risk,
    executionMode: "paper",
    shortSellingEnabled: account.marketType === "USD_M_FUTURES",
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString()
  };

  if ("trades" in account) {
    return {
      ...result,
      trades: account.trades.map((trade) => ({
        id: trade.id,
        candleOpenTime: trade.candleOpenTime.toISOString(),
        action: trade.action.toLowerCase(),
        executionPrice: Number(trade.executionPrice),
        quantity: Number(trade.quantity),
        fee: Number(trade.fee),
        fundingAmount: Number(trade.fundingAmount),
        realizedPnl: Number(trade.realizedPnl),
        reason: trade.reason,
        createdAt: trade.createdAt.toISOString()
      }))
    };
  }

  return result;
}

function isUniqueConstraintError(error: unknown) {
  return typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002";
}

function getId(requestId: string | string[] | undefined) {
  const id = Array.isArray(requestId) ? requestId[0] : requestId;
  return paperAccountIdSchema.safeParse(id);
}

export const createPaperAccount: RequestHandler = async (req, res, next) => {
  const parsed = createPaperAccountSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        message: "Invalid paper account request",
        details: parsed.error.issues
      }
    });
    return;
  }

  // Validate strategy before attempting database creation.
  try {
    getStrategy(parsed.data.strategyName);
  } catch {
    res.status(400).json({
      success: false,
      error: {
        message: `Unknown trading strategy: ${parsed.data.strategyName}`
      }
    });
    return;
  }

  const marketType = parsed.data.marketType === "spot" ? "SPOT" : "USD_M_FUTURES";

  try {
    const account = await createPaperAccountRecord({
      ...parsed.data,
      marketType,
      interval: toStoredInterval(parsed.data.interval),
      feeRate: TAKER_FEE_RATES[marketType]
    });

    res.status(201).json({
      success: true,
      data: serializeAccount(account)
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      res.status(409).json({
        success: false,
        error: { message: "A paper account with this name already exists" }
      });
      return;
    }

    next(error);
  }
};
export const getPaperAccounts: RequestHandler = async (_req, res, next) => {
  try {
    const accounts = await listPaperAccounts();
    res.status(200).json({
      success: true,
      data: await Promise.all(
        accounts.map(async (account) => ({
          ...serializeAccount(account),
          lastCheck: await loadAccountCheck(account)
        }))
      )
    });
  } catch (error) {
    next(error);
  }
};

export const getPaperAccount: RequestHandler = async (req, res, next) => {
  const parsedId = getId(req.params.id);
  if (!parsedId.success) {
    res.status(400).json({
      success: false,
      error: { message: "Invalid paper account ID" }
    });
    return;
  }

  try {
    const account = await findPaperAccount(parsedId.data);
    if (!account) {
      res.status(404).json({
        success: false,
        error: { message: "Paper account not found" }
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: serializeAccount(account)
    });
  } catch (error) {
    next(error);
  }
};

export const updatePaperAccountStatus: RequestHandler = async (
  req,
  res,
  next
) => {
  const parsedId = getId(req.params.id);
  const parsedStatus = paperAccountStatusSchema.safeParse(req.body);
  if (!parsedId.success || !parsedStatus.success) {
    res.status(400).json({
      success: false,
      error: {
        message: "Invalid paper account status request",
        details: parsedStatus.success ? undefined : parsedStatus.error.issues
      }
    });
    return;
  }

  try {
    const status = parsedStatus.data.status === "active"
      ? PaperAccountStatus.ACTIVE
      : PaperAccountStatus.PAUSED;
    const updated = await setPaperAccountStatus(parsedId.data, status);
    if (!updated) {
      res.status(404).json({
        success: false,
        error: { message: "Paper account not found" }
      });
      return;
    }

    const account = await findPaperAccount(parsedId.data);
    if (!account) {
      res.status(404).json({
        success: false,
        error: { message: "Paper account not found" }
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: serializeAccount(account)
    });
  } catch (error) {
    next(error);
  }
};

export const rearmPaperAccountRiskLock: RequestHandler = async (
  req,
  res,
  next
) => {
  const parsedId = getId(req.params.id);
  if (!parsedId.success) {
    res.status(400).json({
      success: false,
      error: { message: "Invalid paper account ID" }
    });
    return;
  }

  try {
    const rearmed = await rearmPaperAccountRisk(parsedId.data);
    if (!rearmed) {
      const account = await findPaperAccount(parsedId.data);
      res.status(account ? 409 : 404).json({
        success: false,
        error: {
          message: account
            ? "Account is not drawdown-locked or still has an open position"
            : "Paper account not found"
        }
      });
      return;
    }

    const account = await findPaperAccount(parsedId.data);
    if (!account) {
      res.status(404).json({
        success: false,
        error: { message: "Paper account not found" }
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: serializeAccount(account)
    });
  } catch (error) {
    next(error);
  }
};

export const getRecentPaperTrades: RequestHandler = async (
  req,
  res,
  next
) => {
  const rawLimit = req.query.limit;
  const limit = rawLimit === undefined ? 10 : Number(rawLimit);

  if (
    (rawLimit !== undefined && typeof rawLimit !== "string") ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    res.status(400).json({
      success: false,
      error: {
        message: "Limit must be an integer between 1 and 100"
      }
    });
    return;
  }

  try {
    const trades = await listRecentPaperTrades(limit);

    res.status(200).json({
      success: true,
      data: trades.map((trade) => ({
        id: trade.id,
        accountName: trade.account.name,
        symbol: trade.account.symbol,
        marketType: trade.account.marketType === "SPOT" ? "spot" : "usdm",
        candleOpenTime: trade.candleOpenTime.toISOString(),
        action: trade.action.toLowerCase(),
        executionPrice: Number(trade.executionPrice),
        quantity: Number(trade.quantity),
        fee: Number(trade.fee),
        fundingAmount: Number(trade.fundingAmount),
        realizedPnl: Number(trade.realizedPnl),
        reason: trade.reason,
        createdAt: trade.createdAt.toISOString()
      }))
    });
  } catch (error) {
    next(error);
  }
};