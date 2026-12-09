/**
 * What: Decides from a headline whether it is crypto news, and about which coins.
 * Why: Ordinary words such as "sol", "eth" and "ripple" must not count as coins.
 */

/** Tickers are matched in capitals only; names in any case. */
const COIN_PATTERNS: Record<string, RegExp[]> = {
  BTC: [/\bbitcoins?\b/i, /\bBTC\b/],
  ETH: [/\bethereum\b/i, /\bETH\b(?! Z[uü]rich)/],
  SOL: [/\bsolana\b/i],
  BNB: [/\bBNB\b/, /\bbinance\b/i],
  XRP: [/\bXRP\b/, /\bRipple Labs\b/i]
};

const CRYPTO_PATTERN =
  /\bcrypto(?:s|currency|currencies)?\b|\bstablecoins?\b|\bblockchain\b/i;

/** US authorities call crypto this; elsewhere it can mean any computer file. */
const OFFICIAL_PATTERN = /\bdigital assets?\b/i;

/** The named coins, an empty list for general crypto news, or null for other news. */
export function findNewsTopics(
  title: string,
  symbols: readonly string[],
  official = false
): string[] | null {
  const isCrypto = CRYPTO_PATTERN.test(title) || (official && OFFICIAL_PATTERN.test(title));
  const named = symbols.filter((symbol) => {
    const coin = symbol.replace(/USDT$/, "");
    const patterns = COIN_PATTERNS[coin];
    return patterns
      ? patterns.some((pattern) => pattern.test(title))
      : // An unknown ticker may be a normal word, so the title must mention crypto too.
        isCrypto && title.split(/[^A-Za-z0-9]+/).includes(coin);
  });
  if (named.length > 0 || isCrypto) {
    return named;
  }
  // Coins that are not traded here are still news about the market.
  return Object.values(COIN_PATTERNS).flat().some((pattern) => pattern.test(title)) ? [] : null;
}
