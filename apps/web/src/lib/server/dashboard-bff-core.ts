import { isExpectedRequestOrigin } from "./session-crypto";
import {
  hasJsonContentType,
  readBoundedBody,
} from "./request-validation";

export interface DashboardBffConfig {
  apiBaseUrl: string;
  apiAuthToken?: string;
  dashboardOrigin?: string;
}

interface UpstreamRequest {
  pathname: string;
  method: "GET" | "PATCH" | "POST";
  query?: URLSearchParams;
  body?: string;
  timeoutMs?: number;
  /** JSON fields a POST may send; the API validates their values. */
  bodyFields?: readonly string[];
}

type RouteResolution = UpstreamRequest | { invalid: true } | null;

const ACCOUNT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 10_000;
/** A backtest runs inside its request. */
const BACKTEST_TIMEOUT_MS = 60_000;
const MAX_UPSTREAM_RESPONSE_BYTES = 2 * 1024 * 1024;
// Format check only; the API enforces the configured symbol allowlist.
const SYMBOL_PATTERN = /^[A-Z0-9]{2,20}$/;

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Vary: "Cookie",
    },
  });
}

export function dashboardErrorResponse(
  status: number,
  code: string,
  message: string,
): Response {
  return jsonResponse(status, {
    success: false,
    error: { code, message },
  });
}

function getAllowedQuery(
  requestUrl: URL,
  allowedNames: readonly string[],
): URLSearchParams | null {
  const allowed = new Set(allowedNames);
  const result = new URLSearchParams();

  for (const name of requestUrl.searchParams.keys()) {
    if (!allowed.has(name) || requestUrl.searchParams.getAll(name).length !== 1) {
      return null;
    }
  }

  for (const name of allowedNames) {
    const value = requestUrl.searchParams.get(name);
    if (value !== null) {
      result.set(name, value);
    }
  }

  return result;
}

function resolveUpstreamRequest(
  request: Request,
  segments: readonly string[],
): RouteResolution {
  const method = request.method.toUpperCase();
  const requestUrl = new URL(request.url);

  if (method === "GET" && segments.length === 1 && segments[0] === "health") {
    if (requestUrl.search || requestUrl.hash) {
      return { invalid: true };
    }
    return { pathname: "/api/health", method: "GET" };
  }

  if (
    method === "GET" &&
    segments.length === 2 &&
    segments[0] === "paper-trading" &&
    segments[1] === "accounts"
  ) {
    if (requestUrl.search || requestUrl.hash) {
      return { invalid: true };
    }
    return { pathname: "/api/paper-trading/accounts", method: "GET" };
  }

  if (
    method === "POST" &&
    segments.length === 2 &&
    segments[0] === "paper-trading" &&
    segments[1] === "accounts"
  ) {
    return requestUrl.search || requestUrl.hash
      ? { invalid: true }
      : {
          pathname: "/api/paper-trading/accounts",
          method: "POST",
          bodyFields: ["name", "symbol", "marketType", "strategyName", "interval", "initialCapital"],
        };
  }

  const plainRoute = ["market/data-status", "market/report", "market/carry", "news", "paper-trading/portfolios", "research/discovery", "research/lina"].find(
    (route) => route === segments.join("/"),
  );
  if (method === "GET" && plainRoute) {
    return requestUrl.search || requestUrl.hash
      ? { invalid: true }
      : { pathname: `/api/${plainRoute}`, method: "GET" };
  }

  if (segments.length === 1 && segments[0] === "backtests") {
    if (requestUrl.hash) {
      return { invalid: true };
    }
    if (method === "POST") {
      return requestUrl.search
        ? { invalid: true }
        : {
            pathname: "/api/backtests",
            method: "POST",
            bodyFields: [
              "symbol",
              "marketType",
              "strategyName",
              "interval",
              "startTime",
              "endTimeExclusive",
              "initialCapital",
            ],
            timeoutMs: BACKTEST_TIMEOUT_MS,
          };
    }
    if (method === "GET") {
      const query = getAllowedQuery(requestUrl, ["limit"]);
      const limit = query?.get("limit") ?? null;
      if (
        !query ||
        (limit !== null &&
          (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100))
      ) {
        return { invalid: true };
      }
      return { pathname: "/api/backtests", method: "GET", query };
    }
  }

  if (method === "GET" && segments.length === 2 && segments[0] === "backtests") {
    return requestUrl.search ||
      requestUrl.hash ||
      !ACCOUNT_ID_PATTERN.test(segments[1])
      ? { invalid: true }
      : {
          pathname: `/api/backtests/${encodeURIComponent(segments[1])}`,
          method: "GET",
        };
  }

  if (
    method === "GET" &&
    segments.length === 2 &&
    segments[0] === "paper-trading" &&
    segments[1] === "trades"
  ) {
    const query = getAllowedQuery(requestUrl, ["limit"]);
    const limit = query?.get("limit");
    if (
      !query ||
      requestUrl.hash ||
      (limit !== undefined && limit !== null &&
        (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100))
    ) {
      return { invalid: true };
    }

    return {
      pathname: "/api/paper-trading/trades",
      method: "GET",
      query,
    };
  }

  if (
    segments.length === 3 &&
    segments[0] === "paper-trading" &&
    segments[1] === "accounts"
  ) {
    if (!ACCOUNT_ID_PATTERN.test(segments[2])) {
      return { invalid: true };
    }

    const accountPath =
      `/api/paper-trading/accounts/${encodeURIComponent(segments[2])}`;
    if (method === "GET") {
      if (requestUrl.search || requestUrl.hash) {
        return { invalid: true };
      }
      return { pathname: accountPath, method: "GET" };
    }

    if (method === "PATCH") {
      if (requestUrl.search || requestUrl.hash) {
        return { invalid: true };
      }
      return { pathname: accountPath, method: "PATCH" };
    }
  }

  if (method === "GET" && segments.join("/") === "paper-trading/skipped") {
    const query = getAllowedQuery(requestUrl, ["limit"]);
    const limit = query?.get("limit") ?? null;
    if (
      !query ||
      requestUrl.hash ||
      (limit !== null && (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100))
    ) {
      return { invalid: true };
    }
    return { pathname: "/api/paper-trading/skipped", method: "GET", query };
  }

  if (method === "POST" && segments.join("/") === "paper-trading/pause-all") {
    return requestUrl.search || requestUrl.hash
      ? { invalid: true }
      : { pathname: "/api/paper-trading/pause-all", method: "POST" };
  }

  if (
    method === "PATCH" &&
    segments.length === 3 &&
    segments[0] === "paper-trading" &&
    segments[1] === "portfolios"
  ) {
    return requestUrl.search || requestUrl.hash || !ACCOUNT_ID_PATTERN.test(segments[2])
      ? { invalid: true }
      : { pathname: `/api/paper-trading/portfolios/${encodeURIComponent(segments[2])}`, method: "PATCH" };
  }

  if (
    method === "POST" &&
    segments.length === 4 &&
    segments[0] === "paper-trading" &&
    segments[1] === "accounts" &&
    segments[3] === "rearm-risk-lock" &&
    !requestUrl.search &&
    !requestUrl.hash
  ) {
    if (!ACCOUNT_ID_PATTERN.test(segments[2])) {
      return { invalid: true };
    }

    return {
      pathname:
        `/api/paper-trading/accounts/${encodeURIComponent(segments[2])}/rearm-risk-lock`,
      method: "POST",
    };
  }

  if (
    method === "GET" &&
    segments.length === 2 &&
    segments[0] === "market" &&
    segments[1] === "candles"
  ) {
    const query = getAllowedQuery(
      requestUrl,
      ["symbol", "marketType", "interval", "limit"],
    );
    if (!query || requestUrl.hash) {
      return { invalid: true };
    }

    const symbol = query.get("symbol");
    const marketType = query.get("marketType");
    const interval = query.get("interval");
    const limit = query.get("limit");
    if (
      symbol === null ||
      !SYMBOL_PATTERN.test(symbol) ||
      (marketType !== null && !["spot", "usdm"].includes(marketType)) ||
      (interval !== null && !["1m", "5m", "15m", "1h", "4h", "1d"].includes(interval)) ||
      (limit !== null &&
        (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 1000))
    ) {
      return { invalid: true };
    }

    return {
      pathname: "/api/market/candles",
      method: "GET",
      query,
    };
  }

  return null;
}

async function validateMutationBody(
  request: Request,
  upstream: UpstreamRequest,
): Promise<string | null | "invalid"> {
  if (upstream.method === "PATCH") {
    if (!hasJsonContentType(request)) {
      return "invalid";
    }

    const boundedBody = await readBoundedBody(request, 4096);
    if (!boundedBody.success) {
      return "invalid";
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(boundedBody.text);
    } catch {
      return "invalid";
    }

    if (
      typeof parsedBody !== "object" ||
      parsedBody === null ||
      Array.isArray(parsedBody) ||
      Object.keys(parsedBody).length !== 1 ||
      !("status" in parsedBody) ||
      typeof parsedBody.status !== "string" ||
      !["active", "paused"].includes(parsedBody.status)
    ) {
      return "invalid";
    }

    return JSON.stringify({ status: parsedBody.status });
  }

  if (upstream.bodyFields) {
    if (!hasJsonContentType(request)) {
      return "invalid";
    }

    const boundedBody = await readBoundedBody(request, 4096);
    if (!boundedBody.success) {
      return "invalid";
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(boundedBody.text);
    } catch {
      return "invalid";
    }

    const allowed = new Set(upstream.bodyFields);
    if (
      typeof parsedBody !== "object" ||
      parsedBody === null ||
      Array.isArray(parsedBody) ||
      !Object.entries(parsedBody).every(
        ([name, value]) =>
          allowed.has(name) &&
          (typeof value === "string" || typeof value === "number"),
      )
    ) {
      return "invalid";
    }

    return JSON.stringify(parsedBody);
  }

  if (upstream.method === "POST") {
    const body = await readBoundedBody(request, 0);
    if (!body.success || body.text.length !== 0) {
      return "invalid";
    }
  }

  return null;
}

function safeUpstreamError(status: number): Response {
  switch (status) {
    case 400:
      return dashboardErrorResponse(400, "INVALID_REQUEST", "The request was rejected.");
    case 404:
      return dashboardErrorResponse(404, "NOT_FOUND", "The requested resource was not found.");
    case 409:
      return dashboardErrorResponse(409, "CONFLICT", "The request conflicts with the current account state.");
    case 422:
      return dashboardErrorResponse(422, "REQUEST_REJECTED", "The request could not be completed.");
    case 429:
      return dashboardErrorResponse(429, "RATE_LIMITED", "Too many requests. Try again shortly.");
    default:
      return dashboardErrorResponse(
        502,
        "UPSTREAM_ERROR",
        "The dashboard service is temporarily unavailable.",
      );
  }
}

export async function handleDashboardBffRequest(
  request: Request,
  segments: readonly string[],
  config: DashboardBffConfig,
  isAuthenticated: () => boolean | Promise<boolean>,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (!(await isAuthenticated())) {
    return dashboardErrorResponse(401, "UNAUTHORIZED", "Sign in to continue.");
  }

  const method = request.method.toUpperCase();
  if (!["GET", "PATCH", "POST"].includes(method)) {
    return dashboardErrorResponse(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
  }

  if (method !== "GET") {
    const requestOrigin = config.dashboardOrigin ?? new URL(request.url).origin;
    if (!isExpectedRequestOrigin(request, requestOrigin)) {
      return dashboardErrorResponse(403, "FORBIDDEN", "Request origin is not allowed.");
    }
  }

  const resolved = resolveUpstreamRequest(request, segments);
  if (!resolved) {
    return dashboardErrorResponse(404, "NOT_FOUND", "Dashboard API route not found.");
  }
  if ("invalid" in resolved) {
    return dashboardErrorResponse(400, "INVALID_REQUEST", "Invalid dashboard request.");
  }
  const upstreamRequest = resolved;

  const body = await validateMutationBody(request, upstreamRequest);
  if (body === "invalid") {
    return dashboardErrorResponse(400, "INVALID_REQUEST", "Invalid dashboard request.");
  }
  if (body !== null) {
    upstreamRequest.body = body;
  }

  const upstreamUrl = new URL(upstreamRequest.pathname, config.apiBaseUrl);
  if (upstreamRequest.query) {
    upstreamUrl.search = upstreamRequest.query.toString();
  }

  const headers = new Headers({ Accept: "application/json" });
  if (upstreamRequest.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (config.apiAuthToken) {
    headers.set("Authorization", `Bearer ${config.apiAuthToken}`);
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetcher(upstreamUrl, {
      method: upstreamRequest.method,
      headers,
      body: upstreamRequest.body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(
        upstreamRequest.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS,
      ),
    });
  } catch {
    return dashboardErrorResponse(
      503,
      "UPSTREAM_UNAVAILABLE",
      "The dashboard service is temporarily unavailable.",
    );
  }

  if (!upstreamResponse.ok) {
    return safeUpstreamError(upstreamResponse.status);
  }

  let responseText: string;
  try {
    responseText = await upstreamResponse.text();
  } catch {
    return dashboardErrorResponse(
      502,
      "UPSTREAM_ERROR",
      "The dashboard service returned an invalid response.",
    );
  }

  if (Buffer.byteLength(responseText, "utf8") > MAX_UPSTREAM_RESPONSE_BYTES) {
    return dashboardErrorResponse(
      502,
      "UPSTREAM_ERROR",
      "The dashboard service returned an invalid response.",
    );
  }

  let responseBody: unknown;
  try {
    responseBody = JSON.parse(responseText);
  } catch {
    return dashboardErrorResponse(
      502,
      "UPSTREAM_ERROR",
      "The dashboard service returned an invalid response.",
    );
  }

  if (
    typeof responseBody !== "object" ||
    responseBody === null ||
    Array.isArray(responseBody)
  ) {
    return dashboardErrorResponse(
      502,
      "UPSTREAM_ERROR",
      "The dashboard service returned an invalid response.",
    );
  }

  return jsonResponse(upstreamResponse.status, responseBody as Record<string, unknown>);
}
