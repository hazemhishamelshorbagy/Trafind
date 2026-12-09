/**
 * What: Refreshes stored exchange order rules once a day per symbol and market.
 * Why: Binance changes steps and minimums, and simulated entries must follow them.
 */
import { saveSymbolRules } from "@trafind/database";
import { fetchBinanceSymbolRules } from "../clients/binance-exchange-info.client.js";
import type { BinanceMarketType } from "../types/market.types.js";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface SymbolRulesSyncDependencies {
  fetchRules: typeof fetchBinanceSymbolRules;
  save: typeof saveSymbolRules;
  now: () => number;
}

/**
 * Returns a sync function that resolves to the symbol's status, or to null when
 * the stored rules are under a day old. A failure is not recorded, so the next
 * call tries again and the previously stored rules stay in use.
 */
export function createSymbolRulesSync(
  overrides: Partial<SymbolRulesSyncDependencies> = {}
) {
  const deps: SymbolRulesSyncDependencies = {
    fetchRules: fetchBinanceSymbolRules,
    save: saveSymbolRules,
    now: Date.now,
    ...overrides
  };
  const lastSyncAt = new Map<string, number>();

  return async function syncSymbolRules(
    symbol: string,
    marketType: BinanceMarketType
  ): Promise<{ status: string } | null> {
    const key = `${symbol}:${marketType}`;
    const last = lastSyncAt.get(key);
    const now = deps.now();

    if (last !== undefined && now - last < ONE_DAY_MS) {
      return null;
    }

    const rules = await deps.fetchRules(symbol, marketType);
    await deps.save(rules);
    lastSyncAt.set(key, now);
    return { status: rules.status };
  };
}
