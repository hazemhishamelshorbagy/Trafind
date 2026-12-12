/**
 * What: Keeps a stored copy of every message delivered to the user's chat.
 * Why: Lina's exposure audit may count only stored records (Revision 5, decision 5). A daily
 * report that named a coin showed that coin's market to the user on that day.
 */
import type { DeliveredAlert } from "./alerts.js";

/** Trading symbols a text names, by full symbol or by coin ("SOLUSDT" or "SOL"). */
export function mentionedSymbols(text: string, symbols: readonly string[]): string[] {
  const upper = text.toUpperCase();
  return symbols.filter((symbol) => {
    const coin = symbol.replace(/USDT$/, "");
    return [symbol, coin].some((name) => new RegExp(`(^|[^A-Z0-9])${name}([^A-Z0-9]|$)`).test(upper));
  });
}

export type SaveSentMessage = (record: DeliveredAlert & { symbols: string[] }) => Promise<void>;

/** The alerter's onDelivered hook: stores the delivered text with the symbols it names. */
export function recordSentMessages(symbols: () => readonly string[], save: SaveSentMessage) {
  return async (delivered: DeliveredAlert): Promise<void> => {
    await save({ ...delivered, symbols: mentionedSymbols(delivered.text, symbols()) });
  };
}
