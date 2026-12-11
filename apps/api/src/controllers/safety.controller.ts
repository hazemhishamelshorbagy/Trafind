/**
 * What: Lists the orders the engine did not place, pauses all paper trading at once, and
 * pauses or resumes a portfolio.
 * Why: Rhea's room shows why a signal did not trade and holds the one switch that stops
 * every strategy order. Stops and risk exits keep running on open positions.
 */
import type { RequestHandler } from "express";
import {
  listRecentSkippedOrders,
  PaperAccountStatus,
  pauseAllPaperTrading,
  setPortfolioStatus
} from "@trafind/database";
import { z } from "zod";
import { paperAccountIdSchema, paperAccountStatusSchema } from "../schemas/paper-trading.schema.js";

const limitSchema = z.coerce.number().int().min(1).max(100).default(30);

export const getSkippedOrders: RequestHandler = async (req, res, next) => {
  const raw = req.query.limit;
  const parsed = limitSchema.safeParse(raw);
  if ((raw !== undefined && typeof raw !== "string") || !parsed.success) {
    res.status(400).json({ success: false, error: { message: "Limit must be an integer between 1 and 100" } });
    return;
  }
  try {
    const skipped = await listRecentSkippedOrders(parsed.data);
    res.status(200).json({
      success: true,
      data: skipped.map((order) => ({
        id: order.id,
        accountName: order.account.name,
        symbol: order.account.symbol,
        marketType: order.account.marketType === "SPOT" ? "spot" : "usdm",
        candleOpenTime: order.candleOpenTime.toISOString(),
        action: order.action.toLowerCase(),
        code: order.code,
        signalReason: order.signalReason,
        signalOpenTime: order.signalOpenTime?.toISOString() ?? null
      }))
    });
  } catch (error) {
    next(error);
  }
};

export const pauseAll: RequestHandler = async (_req, res, next) => {
  try {
    const paused = await pauseAllPaperTrading();
    res.status(200).json({ success: true, data: paused });
  } catch (error) {
    next(error);
  }
};

export const updatePortfolioStatus: RequestHandler = async (req, res, next) => {
  const id = paperAccountIdSchema.safeParse(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  const body = paperAccountStatusSchema.safeParse(req.body);
  if (!id.success || !body.success) {
    res.status(400).json({ success: false, error: { message: "Invalid portfolio status request" } });
    return;
  }
  try {
    const status = body.data.status === "active" ? PaperAccountStatus.ACTIVE : PaperAccountStatus.PAUSED;
    if (!(await setPortfolioStatus(id.data, status))) {
      res.status(404).json({ success: false, error: { message: "Portfolio not found" } });
      return;
    }
    res.status(200).json({ success: true, data: { id: id.data, status: body.data.status } });
  } catch (error) {
    next(error);
  }
};
