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
  direction: "long" | "short" | null;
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

/** What the account's strategy last saw. */
export interface AccountCheck {
  closedAt: string;
  nextAt: string;
  waitingOrder: "buy" | "sell" | null;
  /** Only for EMA cross 20/100. */
  averages: { fast: number; slow: number } | null;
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
  /** Only in the list of accounts. */
  lastCheck?: AccountCheck | null;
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
  marketType: "spot" | "usdm";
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

export type CandleInterval = NonNullable<CandleQuery["interval"]>;

export interface CandleSeriesStatus {
  symbol: string;
  marketType: "spot" | "usdm";
  interval: CandleInterval;
  candles: number;
  firstOpenTime: string;
  lastOpenTime: string;
  missingCandles: number;
  upToDate: boolean;
}

export interface DataStatus {
  checkedAt: string;
  symbols: string[];
  series: CandleSeriesStatus[];
  futuresSeries: FuturesSeriesStatus[];
}

export type MarketEvent =
  | "big-rise"
  | "big-fall"
  | "new-positions-while-rising"
  | "new-positions-while-falling"
  | "positions-closing"
  | "crowded-buyers"
  | "crowded-sellers"
  | "volatile";

export interface CoinReport {
  asOf: string;
  price: number;
  changePercent: number;
  direction: "rising" | "falling" | "unclear";
  movement: "calm" | "normal" | "volatile";
  openInterestChangePercent: number | null;
  fundingPercent: number | null;
  premiumPercent: number | null;
  events: MarketEvent[];
}

export interface MarketReport {
  checkedAt: string;
  /** report is null when the candles are incomplete. */
  coins: { symbol: string; report: CoinReport | null }[];
}

export interface CarryPeriod {
  days: number;
  events: number;
  /** Share of payments where Futures buyers paid sellers, from 0 to 1. */
  positiveShare: number;
  /** Funding a Futures seller received, as a share of the position. */
  funding: number;
  /** Funding less the costs of opening and closing both sides, as a share of all the money used. */
  afterCosts: number;
  /** False when stored funding does not cover the whole window. */
  complete: boolean;
}

export interface CoinCarry {
  symbol: string;
  lastFunding: { time: string; rate: number } | null;
  intervalHours: number | null;
  periods: CarryPeriod[];
  /** gap: Futures price above Spot, as a share of Spot. */
  basis: { openTime: string; spot: number; futures: number; gap: number } | null;
}

export interface CarryReport {
  checkedAt: string;
  coins: CoinCarry[];
}

export type TrustLevel = "official" | "several" | "unconfirmed" | "careful";

export interface Trust {
  level: TrustLevel;
  reason: string;
  /** Other publishers with the same story in their own words. */
  supporters: { source: string; title: string; url: string }[];
}

export interface Headline {
  title: string;
  url: string;
  source: string;
  publishedAt: string;
  /** Empty: the whole market. */
  symbols: string[];
  /** How many sites carried the same title. */
  copies: number;
  trust: Trust;
}

export interface News {
  lastArrivedAt: string | null;
  headlines: Headline[];
}

/** Hourly Futures data other than candles. */
export interface FuturesSeriesStatus extends Omit<CandleSeriesStatus, "marketType" | "interval"> {
  kind: "mark-price" | "premium-index" | "open-interest";
}

export interface BacktestPerformance {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  totalReturn: number;
  maxDrawdown: number;
  profitFactor: number | null;
  netProfit: number;
}

export interface BacktestSummary {
  id: string;
  symbol: string;
  marketType: "spot" | "usdm";
  interval: CandleInterval;
  strategyName: string;
  startTime: string;
  endTimeExclusive: string;
  initialCapital: number;
  finalEquity: number;
  totalCandles: number;
  tradeCount: number;
  performance: BacktestPerformance;
  createdAt: string;
}

export interface BacktestTrade {
  /** Missing in tests saved before short trades existed. */
  side?: "LONG" | "SHORT";
  entryTime: string;
  exitTime: string;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  /** Net of fees and funding. */
  pnl: number;
  exitReason: string;
}

export interface BacktestSide {
  trades: number;
  winningTrades: number;
  pnl: number;
  funding: number;
}

export interface BacktestRun extends BacktestSummary {
  result: {
    trades: BacktestTrade[];
    equityCurve: { time: string; equity: number }[];
    buyAndHold: { totalReturn: number; finalEquity: number };
    rejectedEntries: number;
    /** Missing in tests saved before it was recorded. */
    riskLockedAt?: string | null;
    /** Missing in tests saved before short trades existed. */
    sides?: { long: BacktestSide; short: BacktestSide };
  };
}

export interface BacktestRequest {
  symbol: string;
  marketType: "spot" | "usdm";
  strategyName: string;
  interval: CandleInterval;
  startTime: string;
  endTimeExclusive: string;
  initialCapital: number;
}

export interface NewPaperAccount {
  name: string;
  symbol: string;
  marketType: "spot" | "usdm";
  strategyName: string;
  interval: "1h" | "4h";
  initialCapital: number;
}

/** A forward-test portfolio's progress. It never decides: the archive replay does. */
/** A due order the engine did not place. `code` is trading-core's SkipCode, or the worker's
 * PAUSED and NO_STRATEGY. */
export interface SkippedOrder {
  id: string;
  accountName: string;
  symbol: string;
  marketType: "spot" | "usdm";
  candleOpenTime: string;
  action: "buy" | "sell";
  code: string;
  signalReason: string | null;
  signalOpenTime: string | null;
}

export interface ForwardTestPortfolio {
  id: string;
  name: string;
  idea: "WEEKLY_LONG_SHORT" | "NEW_LISTING_SHORT";
  status: "active" | "paused" | "stopped";
  startsAt: string;
  endsAt: string;
  /** 0 before the start, then 1 to 26. */
  week: number;
  ended: boolean;
  capital: number;
  profit: number;
  long: string[];
  short: string[];
  waiting: string[];
  skipped: string[];
  accounts: number;
  /** Open time of the newest hour every running account has handled. */
  processedThrough: string | null;
  coins: { symbol: string; status: string; side: "long" | "short" | "none"; waiting: boolean; profit: number }[];
}

/** One generated hypothesis of Quinn's Strategy Discovery and what became of it. */
export interface DiscoveryTrial {
  id: string;
  label: string;
  spec: unknown;
  neighbours: string[];
  verdict: "NOT_RUN" | "FAILED" | "REJECTED" | "UNCLEAR" | "PASSED";
  reasons: string[];
  sample: number | null;
  netDouble: number | null;
  signalNetDouble: number | null;
  deflatedSharpe: number | null;
  holmP: number | null;
  noProfitShare: number | null;
}

export interface DiscoveryBatch {
  id: string;
  origin: string;
  template: string;
  axes: Record<string, number[]>;
  plannedOn: string;
  market: "SPOT" | "USD_M_FUTURES";
  family: string;
  idea: string;
  periodStart: string;
  periodEnd: string;
  runStatus: "NOT_RUN" | "FINISHED" | "FAILED";
  runAt: string | null;
  runError: string | null;
  trialsCounted: number | null;
  refused: { label: string; problems: string[] }[];
  duplicates: number;
  syncedAt: string;
  trials: DiscoveryTrial[];
}

export interface Discovery {
  batches: DiscoveryBatch[];
}

export interface LinaHoldout {
  id: string;
  market: "SPOT" | "FUTURES";
  start: string;
  end: string | null;
  kind: "RETROSPECTIVE" | "PROSPECTIVE";
}

export interface LinaExposureCount {
  rows: number;
  latest: string | null;
}

export interface LinaBudgetLine {
  used: number;
  limit: number;
}

export interface LinaDirection {
  direction: string;
  label: string;
  trials: number;
  leads: number;
  inconclusive: number;
  rejected: number;
  failed: number;
  closedOn: string | null;
}

/** A committed campaign and what its journal holds. */
export interface LinaCampaign {
  id: string;
  market: "SPOT" | "FUTURES";
  alpha: number;
  rounds: number;
  approvedOn: string;
  budget: {
    trials: LinaBudgetLine;
    executions: LinaBudgetLine;
    runtimeMinutes: LinaBudgetLine;
    dataRequests: LinaBudgetLine;
    /** Days the user raised the limits. */
    raises: string[];
    /** Null when the database ledger cannot be read. */
    overdrawn: boolean | null;
  };
  batches: { used: number; of: number; list: { batch: string; trials: number; leads: number }[] };
  directions: LinaDirection[];
  /** Candidates, never evidence. */
  leads: { id: string; name: string; direction: string; eventDays: number; meanExcess: number; p: number }[];
}

export interface LinaRound {
  id: string;
  campaign: string;
  round: number;
  holdout: string;
  slice: number;
  share: number | null;
  label: "PROSPECTIVE" | "RETROSPECTIVE";
  approvedOn: string;
  members: { id: string; name: string; confirmed: boolean | null }[];
  state: "WAITING_FOR_SLICE" | "RAN";
}

/** Lina's fixed rules, her committed C0 report and the stored exposure records. */
export interface LinaStatus {
  rules: {
    version: string;
    campaignAlpha: number;
    rounds: number;
    lifetimeAlphaPerMarket: number;
    screenLevel: number;
    batches: number;
    maxBatchSize: number;
    embargoDays: number;
    deflatedSharpeMin: number;
    closeAfterHypotheses: number;
    closeAfterBatchesWithoutLead: number;
    holdouts: LinaHoldout[];
  };
  campaigns: LinaCampaign[];
  rounds: LinaRound[];
  holdoutAudits: { holdout: string; auditedThrough: string | null; exposures: number | null; approvedOn: string | null }[];
  alpha: Record<"SPOT" | "FUTURES", { campaigns: number; rounds: number }> & { lifetimePerMarket: number };
  trials: {
    rows: { study: string; state: "COMPLETE" | "INCOMPLETE"; listed: number; counted: number; reason: string }[];
    unregistered: { source: string; trials: number; note: string }[];
    listed: number;
    counted: number;
    sensitivity: number[];
  };
  h1: { start: string; end: string; clean: boolean };
  /** Null while the exposure tables are not in the database. */
  exposure: Record<"miraSnapshots" | "sentMessages" | "apiReads", LinaExposureCount> | null;
}
