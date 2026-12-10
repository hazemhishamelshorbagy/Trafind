import type {
  ClosedTrade,
  PerformanceInput,
  PerformanceReport,
  SideReport
} from "./performance.types.js";

export function summarizeSide(trades: ClosedTrade[], side: ClosedTrade["side"]): SideReport {
  const matching = trades.filter((trade) => trade.side === side);
  return {
    trades: matching.length,
    winningTrades: matching.filter(({ pnl }) => pnl > 0).length,
    pnl: matching.reduce((sum, { pnl }) => sum + pnl, 0),
    funding: matching.reduce((sum, { funding }) => sum + funding, 0)
  };
}

export function analyzePerformance({
  initialCapital,
  finalEquity,
  trades,
  equityCurve
}: PerformanceInput): PerformanceReport {
  if (
    !Number.isFinite(initialCapital) ||
    initialCapital <= 0 ||
    !Number.isFinite(finalEquity) ||
    finalEquity < 0
  ) {
    throw new Error("Invalid performance input");
  }

  const totalTrades = trades.length;

  const winningTrades = trades.filter(
    (trade) => trade.pnl > 0
  ).length;

  const losingTrades = trades.filter(
    (trade) => trade.pnl < 0
  ).length;

  const winRate =
    totalTrades === 0
      ? 0
      : (winningTrades / totalTrades) * 100;

  const netProfit = finalEquity - initialCapital;

  const totalReturn =
    (netProfit / initialCapital) * 100;

  const grossProfit = trades
    .filter((trade) => trade.pnl > 0)
    .reduce((sum, trade) => sum + trade.pnl, 0);

  const grossLoss = Math.abs(
    trades
      .filter((trade) => trade.pnl < 0)
      .reduce((sum, trade) => sum + trade.pnl, 0)
  );

  // With no losing trades the ratio is unbounded; report null so the value
  // stays JSON-safe when backtest results are stored and served.
  const profitFactor =
    grossLoss === 0
      ? grossProfit > 0
        ? null
        : 0
      : grossProfit / grossLoss;

  let peakEquity = initialCapital;
  let maxDrawdown = 0;

  for (const point of equityCurve) {
    if (!Number.isFinite(point.equity) || point.equity < 0) {
      throw new Error("Invalid equity curve");
    }

    peakEquity = Math.max(peakEquity, point.equity);

    const drawdown =
      ((peakEquity - point.equity) / peakEquity) * 100;

    maxDrawdown = Math.max(maxDrawdown, drawdown);
  }

  return {
    totalTrades,
    winningTrades,
    losingTrades,
    winRate,
    totalReturn,
    maxDrawdown,
    profitFactor,
    netProfit
  };
}
