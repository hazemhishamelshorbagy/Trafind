import { z } from "zod";
import { env } from "../config/env.js";
import { tradingSymbolSchema } from "./trading-symbol.schema.js";

export const createPaperAccountSchema = z.object({
  name: z.string().trim().min(1).max(60),
  symbol: tradingSymbolSchema.default(env.tradingSymbols[0]),
  marketType: z.enum(["spot", "usdm"]),
  initialCapital: z.number().finite().positive().max(1_000_000_000).default(1000),
  strategyName: z.string().trim().min(1).max(100).default("EMA Trend Pullback")
});

export const paperAccountStatusSchema = z.object({
  status: z.enum(["active", "paused"])
});

export const paperAccountIdSchema = z.string().uuid();