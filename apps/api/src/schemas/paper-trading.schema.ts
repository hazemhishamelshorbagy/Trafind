import { z } from "zod";

export const createPaperAccountSchema = z.object({
  name: z.string().trim().min(1).max(60),
  marketType: z.enum(["spot", "usdm"]),
  initialCapital: z.number().finite().positive().max(1_000_000_000).default(1000),
  strategyName: z.string().trim().min(1).max(100).default("EMA Trend Pullback")
});

export const paperAccountStatusSchema = z.object({
  status: z.enum(["active", "paused"])
});

export const paperAccountIdSchema = z.string().uuid();