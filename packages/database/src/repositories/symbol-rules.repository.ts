/**
 * What: Saves and reads each symbol's exchange order rules.
 * Why: The worker refreshes them; paper trading and backtests size entries with them.
 */
import { prisma } from "../client.js";
import type { MarketType } from "../generated/prisma/enums.js";

export interface SaveSymbolRulesInput {
  symbol: string;
  marketType: MarketType;
  status: string;
  /** Decimal strings as the exchange reports them. */
  tickSize: string;
  stepSize: string;
  minQuantity: string;
  maxQuantity: string;
  minNotional: string;
}

/** Creates or replaces the rules for one symbol and market. */
export async function saveSymbolRules(input: SaveSymbolRulesInput) {
  const { symbol, marketType, ...rules } = input;

  await prisma.symbolRules.upsert({
    where: { symbol_marketType: { symbol, marketType } },
    create: input,
    update: rules
  });
}

/** Returns the rules as numbers for the trading engine, or null if never synced. */
export async function findSymbolRules(symbol: string, marketType: MarketType) {
  const row = await prisma.symbolRules.findUnique({
    where: { symbol_marketType: { symbol, marketType } }
  });

  if (!row) {
    return null;
  }

  return {
    tickSize: Number(row.tickSize),
    stepSize: Number(row.stepSize),
    minQuantity: Number(row.minQuantity),
    maxQuantity: Number(row.maxQuantity),
    minNotional: Number(row.minNotional)
  };
}
