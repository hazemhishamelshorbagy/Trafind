/**
 * What: Defines the database-ready shape of a mapped Binance candle.
 * Why: Keeps repository input types explicit and prevents interval or field mismatches.
 */
import type { CandleInterval } from "../generated/prisma/enums.js";

export type MarketType = "SPOT" | "USD_M_FUTURES";

export interface SaveCandleInput {
  symbol: string;
  marketType?: MarketType;
  interval: CandleInterval;
  openTime: Date;
  closeTime: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  quoteAssetVolume: string;
  numberOfTrades: number;
  takerBuyBaseVolume: string;
  takerBuyQuoteVolume: string;
}