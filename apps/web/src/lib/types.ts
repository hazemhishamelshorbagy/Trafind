export interface ApiResponse<T> {
  success: boolean;
  data: T;
}

export interface HealthResponse {
  success: boolean;
  message: string;
  timestamp: string;
}

export interface PaperPosition {
  hasOpenPosition: boolean;
  direction: "long" | null;
  quantity: number;
  entryPrice: number | null;
  markPrice: number | null;
  unrealizedPnl: number | null;
}

export interface PaperRiskMetrics {
  dailyLossAmount: number | null;
  dailyLossPercent: number | null;
  dailyLossLimitPercent: number;
  currentDrawdownAmount: number | null;
  currentDrawdownPercent: number | null;
  maxDrawdownLimitPercent: number;
  maxDrawdownLocked: boolean;
  riskLockReason: "MAX_DRAWDOWN_LIMIT" | null;
}

export interface PaperAccount {
  id: string;
  name: string;
  symbol: string;
  marketType: "spot" | "usdm";
  interval: string;
  strategyName: string;
  status: "active" | "paused";
  maxDrawdownLocked: boolean;
  marginMode: string | null;
  leverage: number;
  initialCapital: number;
  cash: number;
  assetQuantity: number;
  averageEntryPrice: number | null;
  stopLossPrice: number | null;
  isolatedMargin: number;
  realizedPnl: number;
  equity: number;
  unrealizedPnl: number | null;
  lastMarkPrice: number | null;
  lastProcessedOpenTime: string | null;
  position: PaperPosition;
  risk: PaperRiskMetrics;
  createdAt: string;
  updatedAt: string;
  executionMode: "paper";
  shortSellingEnabled: boolean;
}

export interface PaperTrade {
  id: string;
  candleOpenTime: string;
  action: "buy" | "sell" | "funding";
  executionPrice: number;
  quantity: number;
  fee: number;
  fundingAmount: number;
  realizedPnl: number;
  reason: string;
  createdAt: string;
}

export interface PaperAccountDetail extends PaperAccount {
  trades: PaperTrade[];
}
export interface RecentPaperTrade {
  id: string;
  accountName: string;
  symbol: string;
  candleOpenTime: string;
  action: "buy" | "sell" | "funding";
  executionPrice: number;
  quantity: number;
  fee: number;
  fundingAmount: number;
  realizedPnl: number;
  reason: string;
  createdAt: string;
}

export interface Candle {
  openTime: string;
  closeTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  quoteAssetVolume: number;
  numberOfTrades: number;
  takerBuyBaseVolume: number;
  takerBuyQuoteVolume: number;
}

export interface CandleQuery {
  symbol: string;
  marketType?: "spot" | "usdm";
  interval?: "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
  limit?: number;
}