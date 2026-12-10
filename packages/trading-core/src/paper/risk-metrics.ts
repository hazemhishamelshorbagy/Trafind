export const MAX_DAILY_LOSS = 0.03;
export const MAX_DRAWDOWN = 0.1;
export const DAILY_LOSS_LIMIT_REASON = "DAILY_LOSS_LIMIT";
export const MAX_DRAWDOWN_LIMIT_REASON = "MAX_DRAWDOWN_LIMIT";

export interface PaperRiskCalculationState {
  equity: number;
  peakEquity: number;
  dailyStartingEquity: number;
  maxDrawdownLocked: boolean;
}

export interface PaperRiskMetrics {
  dailyLossAmount: number | null;
  dailyLossRatio: number;
  dailyLossPercent: number | null;
  dailyLossLimitPercent: number;
  currentDrawdownAmount: number | null;
  currentDrawdownRatio: number;
  currentDrawdownPercent: number | null;
  maxDrawdownLimitPercent: number;
  maxDrawdownLocked: boolean;
  riskLockReason: typeof MAX_DRAWDOWN_LIMIT_REASON | null;
}

export function calculatePaperRiskMetrics(
  account: PaperRiskCalculationState,
): PaperRiskMetrics {
  const dailyLossAmount = account.dailyStartingEquity - account.equity;
  const dailyLossRatio = dailyLossAmount / account.dailyStartingEquity;
  const currentDrawdownAmount = account.peakEquity - account.equity;
  const currentDrawdownRatio =
    currentDrawdownAmount / account.peakEquity;

  return {
    dailyLossAmount: Number.isFinite(dailyLossAmount)
      ? dailyLossAmount
      : null,
    dailyLossRatio,
    dailyLossPercent:
      account.dailyStartingEquity > 0 && Number.isFinite(dailyLossRatio)
        ? dailyLossRatio * 100
        : null,
    dailyLossLimitPercent: MAX_DAILY_LOSS * 100,
    currentDrawdownAmount: Number.isFinite(currentDrawdownAmount)
      ? currentDrawdownAmount
      : null,
    currentDrawdownRatio,
    currentDrawdownPercent:
      account.peakEquity > 0 && Number.isFinite(currentDrawdownRatio)
        ? currentDrawdownRatio * 100
        : null,
    maxDrawdownLimitPercent: MAX_DRAWDOWN * 100,
    maxDrawdownLocked: account.maxDrawdownLocked,
    riskLockReason: account.maxDrawdownLocked
      ? MAX_DRAWDOWN_LIMIT_REASON
      : null,
  };
}

/** `assetQuantity` is negative for a short, which gains when the price falls. */
export function calculatePaperUnrealizedPnl(
  assetQuantity: number,
  averageEntryPrice: number | null,
  markPrice: number | null,
): number | null {
  if (assetQuantity === 0) {
    return 0;
  }
  if (averageEntryPrice === null || markPrice === null) {
    return null;
  }

  return (markPrice - averageEntryPrice) * assetQuantity;
}

export interface PaperAccountMetricsInput extends PaperRiskCalculationState {
  status: "ACTIVE" | "PAUSED";
  assetQuantity: number;
  averageEntryPrice: number | null;
  lastMarkPrice: number | null;
}

export function projectPaperAccountMetrics(
  account: PaperAccountMetricsInput,
) {
  const hasOpenPosition = account.assetQuantity !== 0;
  const unrealizedPnl = calculatePaperUnrealizedPnl(
    account.assetQuantity,
    account.averageEntryPrice,
    account.lastMarkPrice,
  );
  const riskMetrics = calculatePaperRiskMetrics(account);

  return {
    status: account.status === "ACTIVE" ? "active" as const : "paused" as const,
    unrealizedPnl: hasOpenPosition
      ? unrealizedPnl !== null && Number.isFinite(unrealizedPnl)
        ? unrealizedPnl
        : null
      : 0,
    position: {
      hasOpenPosition,
      direction: hasOpenPosition
        ? account.assetQuantity > 0 ? "long" as const : "short" as const
        : null,
      quantity: Math.abs(account.assetQuantity),
      entryPrice: hasOpenPosition ? account.averageEntryPrice : null,
      markPrice: hasOpenPosition ? account.lastMarkPrice : null,
      unrealizedPnl: hasOpenPosition
        ? unrealizedPnl !== null && Number.isFinite(unrealizedPnl)
          ? unrealizedPnl
          : null
        : null,
    },
    risk: {
      dailyLossAmount: riskMetrics.dailyLossAmount,
      dailyLossPercent: riskMetrics.dailyLossPercent,
      dailyLossLimitPercent: riskMetrics.dailyLossLimitPercent,
      currentDrawdownAmount: riskMetrics.currentDrawdownAmount,
      currentDrawdownPercent: riskMetrics.currentDrawdownPercent,
      maxDrawdownLimitPercent: riskMetrics.maxDrawdownLimitPercent,
      maxDrawdownLocked: riskMetrics.maxDrawdownLocked,
      riskLockReason: riskMetrics.riskLockReason,
    },
  };
}
