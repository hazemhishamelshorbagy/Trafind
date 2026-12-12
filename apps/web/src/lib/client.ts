import type {
  ApiResponse,
  BacktestRequest,
  BacktestRun,
  BacktestSummary,
  Candle,
  CandleQuery,
  CarryReport,
  DataStatus,
  ForwardTestPortfolio,
  HealthResponse,
  MarketReport,
  NewPaperAccount,
  News,
  Discovery,
  LinaStatus,
  PaperAccount,
  PaperAccountDetail,
  RecentPaperTrade,
  SkippedOrder,
} from "./types";

export class DashboardApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "DashboardApiError";
  }
}

function getErrorDetails(
  status: number,
  result: unknown,
): { code: string; message: string } {
  const error =
    typeof result === "object" && result !== null && "error" in result
      ? result.error
      : undefined;
  const responseMessage =
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
      ? error.message
      : undefined;
  const responseCode =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : undefined;

  if (status === 401) {
    return {
      code: "UNAUTHORIZED",
      message: "Your dashboard session has expired. Sign in again.",
    };
  }
  if (status === 403) {
    return { code: "FORBIDDEN", message: "This dashboard request is not allowed." };
  }
  if (status === 502) {
    return {
      code: "UPSTREAM_ERROR",
      message: "The dashboard service is temporarily unavailable.",
    };
  }
  if (status === 503) {
    return {
      code: "SERVICE_UNAVAILABLE",
      message: "The dashboard service is temporarily unavailable.",
    };
  }

  return {
    code: responseCode ?? "API_ERROR",
    message: responseMessage ?? "Something went wrong with the dashboard request.",
  };
}

async function request<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(`/api/dashboard${endpoint}`, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options?.body ? { "Content-Type": "application/json" } : {}),
        ...options?.headers,
      },
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new DashboardApiError(
      "Unable to connect to the dashboard service.",
      0,
      "NETWORK_ERROR",
    );
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new DashboardApiError(
      "The dashboard service returned an invalid response.",
      response.status,
      "INVALID_RESPONSE",
    );
  }

  if (
    !response.ok ||
    (typeof result === "object" &&
      result !== null &&
      "success" in result &&
      result.success === false)
  ) {
    const details = getErrorDetails(response.status, result);
    throw new DashboardApiError(details.message, response.status, details.code);
  }

  return result as T;
}

export async function getHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/health");
}

export async function getPaperAccounts(): Promise<PaperAccount[]> {
  const response = await request<ApiResponse<PaperAccount[]>>(
    "/paper-trading/accounts"
  );

  return response.data;
}

export async function getForwardTestPortfolios(): Promise<ForwardTestPortfolio[]> {
  const response = await request<ApiResponse<ForwardTestPortfolio[]>>("/paper-trading/portfolios");
  return response.data;
}

export async function getPaperAccount(
  id: string
): Promise<PaperAccountDetail> {
  const response = await request<ApiResponse<PaperAccountDetail>>(
    `/paper-trading/accounts/${encodeURIComponent(id)}`
  );

  return response.data;
}

export async function updatePaperAccountStatus(
  id: string,
  status: "active" | "paused",
): Promise<PaperAccount> {
  const response = await request<ApiResponse<PaperAccount>>(
    `/paper-trading/accounts/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );

  return response.data;
}

export async function getSkippedOrders(limit = 30): Promise<SkippedOrder[]> {
  const response = await request<ApiResponse<SkippedOrder[]>>(`/paper-trading/skipped?limit=${limit}`);
  return response.data;
}

export async function pauseAllPaperTrading(): Promise<{ accounts: number; portfolios: number }> {
  const response = await request<ApiResponse<{ accounts: number; portfolios: number }>>(
    "/paper-trading/pause-all",
    { method: "POST" },
  );
  return response.data;
}

export async function updatePortfolioStatus(id: string, status: "active" | "paused"): Promise<void> {
  await request<ApiResponse<unknown>>(`/paper-trading/portfolios/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function rearmPaperAccountRiskLock(
  id: string,
): Promise<PaperAccount> {
  const response = await request<ApiResponse<PaperAccount>>(
    `/paper-trading/accounts/${encodeURIComponent(id)}/rearm-risk-lock`,
    { method: "POST" },
  );

  return response.data;
}

export async function getRecentPaperTrades(
  limit = 10
): Promise<RecentPaperTrade[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  const response = await request<ApiResponse<RecentPaperTrade[]>>(
    `/paper-trading/trades?${query.toString()}`
  );

  return response.data;
}

export async function getMarketCandles(
  query: CandleQuery,
): Promise<Candle[]> {
  const parameters = new URLSearchParams({
    symbol: query.symbol,
    ...(query.marketType ? { marketType: query.marketType } : {}),
    ...(query.interval ? { interval: query.interval } : {}),
    ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
  });
  const response = await request<ApiResponse<{ candles: Candle[] }>>(
    `/market/candles?${parameters.toString()}`,
  );

  return response.data.candles;
}

export async function getMarketReport(): Promise<MarketReport> {
  const response = await request<ApiResponse<MarketReport>>("/market/report");
  return response.data;
}

export async function getCarryReport(): Promise<CarryReport> {
  const response = await request<ApiResponse<CarryReport>>("/market/carry");
  return response.data;
}

export async function getLina(): Promise<LinaStatus> {
  const response = await request<ApiResponse<LinaStatus>>("/research/lina");
  return response.data;
}

export async function getDiscovery(): Promise<Discovery> {
  const response = await request<ApiResponse<Discovery>>("/research/discovery");
  return response.data;
}

export async function getNews(): Promise<News> {
  const response = await request<ApiResponse<News>>("/news");
  return response.data;
}

export async function getDataStatus(): Promise<DataStatus> {
  const response = await request<ApiResponse<DataStatus>>("/market/data-status");
  return response.data;
}

export async function createPaperAccount(account: NewPaperAccount): Promise<PaperAccount> {
  const response = await request<ApiResponse<PaperAccount>>("/paper-trading/accounts", {
    method: "POST",
    body: JSON.stringify(account),
  });
  return response.data;
}

export async function getBacktests(limit = 20): Promise<BacktestSummary[]> {
  const response = await request<ApiResponse<BacktestSummary[]>>(`/backtests?limit=${limit}`);
  return response.data;
}

export async function getBacktest(id: string): Promise<BacktestRun> {
  const response = await request<ApiResponse<BacktestRun>>(
    `/backtests/${encodeURIComponent(id)}`,
  );
  return response.data;
}

export async function runBacktest(input: BacktestRequest): Promise<BacktestRun> {
  const response = await request<ApiResponse<BacktestRun>>("/backtests", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return response.data;
}
