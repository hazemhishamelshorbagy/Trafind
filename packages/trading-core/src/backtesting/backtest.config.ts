export interface BacktestConfig {
  initialCapital: number;

  feeRate: number;
  slippageRate: number;

  riskPerTrade: number;
  maxOpenPositions: number;
  maxDailyLoss: number;
  maxDrawdown: number;
}

/**
 * Binance's market-order (taker) fee for a regular account without the BNB
 * discount. Futures: support article 360033544231, updated 2026-05-01.
 */
export const TAKER_FEE_RATES = { SPOT: 0.001, USD_M_FUTURES: 0.0005 } as const;

/** Spot costs; Futures runs replace feeRate. */
export const defaultBacktestConfig: BacktestConfig = {
  initialCapital: 1000,

  feeRate: TAKER_FEE_RATES.SPOT,
  slippageRate: 0.0005,

  riskPerTrade: 0.01,
  maxOpenPositions: 1,
  maxDailyLoss: 0.03,
  maxDrawdown: 0.10
};
