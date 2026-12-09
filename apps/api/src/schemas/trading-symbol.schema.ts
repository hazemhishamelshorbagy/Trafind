/**
 * What: Validates a request's symbol against the configured trading symbols.
 * Why: The API serves only markets the worker collects, from one shared list.
 */
import { z } from "zod";
import { env } from "../config/env.js";

export function createTradingSymbolSchema(allowed: readonly string[]) {
  const allowedSet = new Set(allowed);
  return z
    .string()
    .trim()
    .toUpperCase()
    .refine((symbol) => allowedSet.has(symbol), {
      message: `Symbol must be one of: ${allowed.join(", ")}`,
    });
}

export const tradingSymbolSchema = createTradingSymbolSchema(env.tradingSymbols);
