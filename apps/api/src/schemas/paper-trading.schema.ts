import { PAPER_INTERVALS } from "@trafind/trading-core";
import { z } from "zod";
import { env } from "../config/env.js";
import { tradingSymbolSchema } from "./trading-symbol.schema.js";

export const createPaperAccountSchema = z.object({
  name: z.string().trim().min(1).max(60),
  symbol: tradingSymbolSchema.default(env.tradingSymbols[0]),
  marketType: z.enum(["spot", "usdm"]),
  initialCapital: z.number().finite().positive().max(1_000_000_000).default(1000),
  strategyName: z.string().trim().min(1).max(100).default("EMA Trend Pullback"),
  interval: z.enum(PAPER_INTERVALS).default("1h")
}).refine(({ marketType, interval }) => marketType === "usdm" || interval === "1h", {
  // Spot backtests fill on the strategy's own candles, so 4h Spot would not match them.
  message: "Spot accounts trade on 1h candles only",
  path: ["interval"]
});

export const paperAccountStatusSchema = z.object({
  status: z.enum(["active", "paused"])
});

export const paperAccountIdSchema = z.string().uuid();