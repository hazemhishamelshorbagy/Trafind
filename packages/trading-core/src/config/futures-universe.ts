/**
 * What: Which Futures contracts forward test 1 may trade, and how its 20 coins are chosen.
 * Why: The live portfolio and the archive replay must pick the same contracts, so the rule
 * lives here once. Studies 7 and 8 used the same exclusions in their own scripts.
 */

/** Dollar-linked coins, gold, wrapped coins and index contracts follow something else. */
const LEFT_OUT = new Set([
  "USDC", "BUSD", "TUSD", "USDP", "PAX", "DAI", "FDUSD", "USDS", "USDSB", "SUSD", "UST", "USDE", "PYUSD",
  "XUSD", "USD1", "RLUSD", "BFUSD", "AEUR", "EUR", "EURI", "GBP", "AUD", "TRY", "BRL", "RUB", "UAH",
  "NGN", "ZAR", "PLN", "ARS", "JPY", "MXN", "COP", "CZK", "IDRT", "BIDR", "BVND", "PAXG", "XAUT",
  "WBTC", "WBETH", "BETH", "BNSOL", "U", "USDT", "BTCDOM", "DEFI", "FOOTBALL", "BLUEBIRD", "XAU", "XAG",
]);

/**
 * A USDT perpetual that follows a coin. `underlyingType` is Binance's label; anything but
 * "COIN" (shares, metals, oil, indexes) is left out.
 */
export function isCoinContract(symbol: string, underlyingType = "COIN"): boolean {
  const coin = symbol.slice(0, -4);
  return (
    underlyingType === "COIN" &&
    /^[A-Z0-9]+USDT$/.test(symbol) &&
    !LEFT_OUT.has(coin) &&
    !/(UP|DOWN|BULL|BEAR)$/.test(coin)
  );
}

export interface UniverseCandidate {
  symbol: string;
  /** USDT volume of each full UTC day before the choice, oldest first. */
  dailyVolumes: readonly number[];
  /** Full UTC days it has traded before the choice. */
  tradingDays: number;
}

export const LONG_SHORT_UNIVERSE = { size: 20, volumeDays: 30, minimumDays: 90 } as const;

const median = (values: number[]) => {
  const sorted = [...values].sort((left, right) => left - right);
  return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;
};

export interface ChosenCoin {
  symbol: string;
  medianVolume: number;
}

/** The contracts with the highest median daily volume over the last 30 days, best first; ties go alphabetically. */
export function chooseLongShortUniverse(candidates: readonly UniverseCandidate[]): ChosenCoin[] {
  const { size, volumeDays, minimumDays } = LONG_SHORT_UNIVERSE;
  return candidates
    .filter(({ tradingDays, dailyVolumes }) => tradingDays >= minimumDays && dailyVolumes.length >= volumeDays)
    .map(({ symbol, dailyVolumes }) => ({ symbol, medianVolume: median(dailyVolumes.slice(-volumeDays)) }))
    .sort((left, right) => right.medianVolume - left.medianVolume || left.symbol.localeCompare(right.symbol))
    .slice(0, size);
}
