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

/**
 * The same costs and risk per trade with the daily loss limit and the drawdown lock turned off
 * (a limit of 100%). Studies report it beside the account run, so the signal is judged apart
 * from the account's limits (docs/strategy-research.md, "Rules for every study").
 */
export function signalOnly(config: BacktestConfig): BacktestConfig {
  return { ...config, maxDailyLoss: 1, maxDrawdown: 1 };
}
