import { z } from "zod";
import {
  CANDLE_INTERVAL_NAMES,
  intervalDurationMs,
  type CandleIntervalName
} from "@trafind/trading-core";
import { tradingSymbolSchema } from "./trading-symbol.schema.js";
import { env } from "../config/env.js";

export const MIN_BACKTEST_CANDLES = 201;
/** The backtest runs inside the request, so its length is bounded. */
export const MAX_BACKTEST_CANDLES = 20_000;

/** Futures pay funding on whole hours, so longer candles are replayed hour by hour. */
export function executionInterval(
  marketType: "spot" | "usdm",
  interval: CandleIntervalName
): CandleIntervalName {
  return marketType === "usdm" && intervalDurationMs(interval) > intervalDurationMs("1h")
    ? "1h"
    : interval;
}

const MINUTE_ALIGNED_UTC_ISO =
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00(?:\.000)?Z$/;

const utcMinute = z.string().refine(
  (value) => {
    const time = Date.parse(value);
    const normalized = value.endsWith(".000Z")
      ? value
      : value.replace(/Z$/, ".000Z");

    return (
      Number.isFinite(time) &&
      MINUTE_ALIGNED_UTC_ISO.test(value) &&
      new Date(time).toISOString() === normalized
    );
  },
  "Must be a UTC ISO timestamp on a whole minute, ending in Z"
);

export const backtestRequestSchema = z.object({
  symbol: tradingSymbolSchema.default(env.tradingSymbols[0]),
  marketType: z.enum(["spot", "usdm"]).default("spot"),
  interval: z.enum(CANDLE_INTERVAL_NAMES).default("1h"),
  startTime: utcMinute,
  strategyName: z.string()
    .trim()
    .min(1)
    .max(100)
    .default("EMA Trend Pullback"),
  endTimeExclusive: utcMinute,
  initialCapital: z.number().finite().positive().max(1_000_000_000).default(1000),

}).superRefine((request, context) => {
  const candleMs = intervalDurationMs(request.interval);
  let aligned = true;

  for (const field of ["startTime", "endTimeExclusive"] as const) {
    if (Date.parse(request[field]) % candleMs !== 0) {
      aligned = false;
      context.addIssue({
        code: "custom",
        path: [field],
        message: `Must be the open time of a ${request.interval} candle (UTC)`
      });
    }
  }

  if (!aligned) {
    return;
  }

  const candles =
    (Date.parse(request.endTimeExclusive) - Date.parse(request.startTime)) / candleMs;

  if (candles <= 0) {
    context.addIssue({
      code: "custom",
      path: ["endTimeExclusive"],
      message: "Must be later than startTime"
    });
    return;
  }

  const replayed = executionInterval(request.marketType, request.interval);
  const replayedCandles = candles * (candleMs / intervalDurationMs(replayed));

  if (candles < MIN_BACKTEST_CANDLES || replayedCandles > MAX_BACKTEST_CANDLES) {
    context.addIssue({
      code: "custom",
      path: ["endTimeExclusive"],
      message: replayed === request.interval
        ? `Range must hold between ${MIN_BACKTEST_CANDLES} and ${MAX_BACKTEST_CANDLES} candles`
        : `Range must hold at least ${MIN_BACKTEST_CANDLES} candles and at most ${MAX_BACKTEST_CANDLES} hours`
    });
  }
});

export const backtestHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20)
});
