/**
 * What: Converts a Binance REST kline array into a normalized candle object.
 * Why: Separates external array indexes from the application's candle representation.
 */
import type { BinanceInterval, BinanceKline, MappedCandle } from "../types/market.types.js";

export function mapBinanceKline(
  kline: BinanceKline,
  symbol: string,
  interval: BinanceInterval
): MappedCandle {
  return {
    symbol,
    interval,

    openTime: new Date(kline[0]),
    closeTime: new Date(kline[6]),

    open: kline[1],
    high: kline[2],
    low: kline[3],
    close: kline[4],
    volume: kline[5],

    quoteAssetVolume: kline[7],
    numberOfTrades: kline[8],
    takerBuyBaseVolume: kline[9],
    takerBuyQuoteVolume: kline[10]
  };
}