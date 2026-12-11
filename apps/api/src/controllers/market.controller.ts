/**
 * What: Handles market-candle HTTP requests and validates query parameters.
 * Why: Separates request validation and response formatting from route registration.
 */
import type { RequestHandler } from "express";
import { findLatestCandles, summarizeCandleSeries, summarizeFuturesData } from "@trafind/database";
import { toStoredInterval } from "@trafind/trading-core";
import { candlesQuerySchema } from "../schemas/validation-schema.js";
import { env } from "../config/env.js";
import { cacheFor, describeCandleSeries, describeFuturesSeries } from "../services/data-status.js";
import { loadCarryReport } from "../services/carry-report.js";
import { loadMarketReport } from "../services/market-report.js";

/** Counting every stored candle is slow, so callers share a one-minute result. */
const loadDataStatus = cacheFor(60_000, async () => {
  const [summaries, futures] = await Promise.all([
    summarizeCandleSeries(env.tradingSymbols),
    summarizeFuturesData(env.tradingSymbols)
  ]);
  const now = new Date();

  return {
    checkedAt: now.toISOString(),
    symbols: env.tradingSymbols,
    series: summaries.map((summary) => describeCandleSeries(summary, now)),
    futuresSeries: futures.map((summary) => describeFuturesSeries(summary, now))
  };
});

const loadMarketReports = cacheFor(60_000, async () => {
  const now = new Date();
  return {
    checkedAt: now.toISOString(),
    coins: await Promise.all(env.tradingSymbols.map((symbol) => loadMarketReport(symbol, now)))
  };
});

const loadCarryReports = cacheFor(60_000, async () => {
  const now = new Date();
  return {
    checkedAt: now.toISOString(),
    coins: await Promise.all(env.tradingSymbols.map((symbol) => loadCarryReport(symbol, now)))
  };
});

export const getCarryReport: RequestHandler = async (_req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await loadCarryReports() });
  } catch (error) {
    next(error);
  }
};

export const getMarketReport: RequestHandler = async (_req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await loadMarketReports() });
  } catch (error) {
    next(error);
  }
};

export const getDataStatus: RequestHandler = async (_req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await loadDataStatus() });
  } catch (error) {
    next(error);
  }
};

export const getCandles: RequestHandler = async (req, res, next) => {
  const result = candlesQuerySchema.safeParse(req.query);

  if (!result.success) {
    res.status(400).json({
      success: false,
      error: {
        message: "Invalid query parameters",
        details: result.error.issues
      }
    });

    return;
  }

  const { symbol, marketType, interval, limit } = result.data;
  const databaseMarketType = marketType === "spot"
    ? "SPOT"
    : "USD_M_FUTURES";

  try {
    const candles = await findLatestCandles(
      symbol,
      toStoredInterval(interval),
      limit,
      databaseMarketType
    );

    res.status(200).json({
      success: true,
      data: {
        symbol,
        marketType,
        interval,
        count: candles.length,
        candles: candles.map((candle) => ({
          openTime: candle.openTime.toISOString(),
          closeTime: candle.closeTime.toISOString(),
          open: Number(candle.open),
          high: Number(candle.high),
          low: Number(candle.low),
          close: Number(candle.close),
          volume: Number(candle.volume),
          quoteAssetVolume: Number(candle.quoteAssetVolume),
          numberOfTrades: candle.numberOfTrades,
          takerBuyBaseVolume: Number(candle.takerBuyBaseVolume),
          takerBuyQuoteVolume: Number(candle.takerBuyQuoteVolume)
        }))
      }
    });
  } catch (error) {
    next(error);
  }
};