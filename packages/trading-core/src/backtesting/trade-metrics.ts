/**
 * What: One standard set of trade metrics for every study: win rate, profit factor, average
 * win and loss, payoff, expectancy, and the result without the best trades.
 * Why: Studies 1 to 6 kept no trade list, so these could not be given later without a rerun.
 * Every study now reports the same numbers from the same function.
 */

export interface TradeOutcome {
  /** Profit after fees, slippage and funding, in the account's currency. */
  pnl: number;
  side?: "LONG" | "SHORT";
}

export interface TradeMetrics {
  trades: number;
  wins: number;
  losses: number;
  /** Share of trades with a profit, from 0 to 1; null without trades. */
  winRate: number | null;
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
  /** Gross profit over gross loss; null when nothing lost. */
  profitFactor: number | null;
  averageWin: number | null;
  averageLoss: number | null;
  /** Average win over average loss; null without both. */
  payoff: number | null;
  /** Average profit per trade; null without trades. */
  expectancy: number | null;
  /** Net profit with the five most profitable trades left out. */
  withoutBestFive: number;
}

export function summarizeTrades(outcomes: readonly TradeOutcome[]): TradeMetrics {
  const pnls = outcomes.map(({ pnl }) => pnl);
  if (!pnls.every(Number.isFinite)) {
    throw new Error("Trade results must be finite numbers");
  }
  const wins = pnls.filter((pnl) => pnl > 0);
  const losses = pnls.filter((pnl) => pnl < 0);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const grossProfit = sum(wins);
  const grossLoss = -sum(losses);
  const averageWin = wins.length ? grossProfit / wins.length : null;
  const averageLoss = losses.length ? grossLoss / losses.length : null;
  const netProfit = grossProfit - grossLoss;
  const bestFive = [...pnls].sort((left, right) => right - left).slice(0, 5).filter((pnl) => pnl > 0);
  return {
    trades: pnls.length,
    wins: wins.length,
    losses: losses.length,
    winRate: pnls.length ? wins.length / pnls.length : null,
    netProfit,
    grossProfit,
    grossLoss,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
    averageWin,
    averageLoss,
    payoff: averageWin !== null && averageLoss !== null ? averageWin / averageLoss : null,
    expectancy: pnls.length ? netProfit / pnls.length : null,
    withoutBestFive: netProfit - sum(bestFive),
  };
}

/** The same metrics for all trades, longs alone, and shorts alone. */
export function summarizeTradesBySide(outcomes: readonly TradeOutcome[]) {
  return {
    all: summarizeTrades(outcomes),
    long: summarizeTrades(outcomes.filter(({ side }) => side === "LONG")),
    short: summarizeTrades(outcomes.filter(({ side }) => side === "SHORT")),
  };
}
