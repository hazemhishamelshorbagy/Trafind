/**
 * What: Declares and validates market-candle query parameters with Zod.
 * Why: Applies allowed symbols, intervals, limits, defaults, and type coercion centrally.
 */
import { z } from "zod";
import { CANDLE_INTERVAL_NAMES } from "@trafind/trading-core";
import { tradingSymbolSchema } from "./trading-symbol.schema.js";

export const candlesQuerySchema = z.object({
  symbol: tradingSymbolSchema,
  marketType: z.enum(["spot", "usdm"]).default("spot"),

  interval: z
    .enum(CANDLE_INTERVAL_NAMES)
    .default("1h"),

  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(1000)
    .default(100)
});
