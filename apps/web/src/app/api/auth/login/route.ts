import { NextResponse } from "next/server";
import { getDashboardServerConfig } from "@/lib/server/dashboard-config";
import { DashboardConfigurationError } from "@/lib/server/dashboard-config-core";
import { dashboardErrorResponse } from "@/lib/server/dashboard-bff-core";
import { readJsonObject } from "@/lib/server/request-validation";
import { isExpectedRequestOrigin, passwordMatches } from "@/lib/server/session-crypto";
import { setDashboardSessionCookie } from "@/lib/server/dashboard-session";
import {
  dashboardLoginRateLimiter,
  getLoginRateLimitKey,
} from "@/lib/server/login-rate-limit";

function configErrorResponse(error: unknown): Response | null {
  if (error instanceof DashboardConfigurationError) {
    return dashboardErrorResponse(
      503,
      "DASHBOARD_CONFIGURATION",
      "Dashboard authentication is not configured.",
    );
  }

  return null;
}

export async function POST(request: Request): Promise<Response> {
  let config;
  try {
    config = getDashboardServerConfig();
  } catch (error) {
    const response = configErrorResponse(error);
    if (response) {
      return response;
    }
    throw error;
  }

  const expectedOrigin = config.dashboardOrigin ?? new URL(request.url).origin;
  if (!isExpectedRequestOrigin(request, expectedOrigin)) {
    return dashboardErrorResponse(403, "FORBIDDEN", "Request origin is not allowed.");
  }

  const rateLimitKey = getLoginRateLimitKey(
    request,
    config.trustProxy,
    config.dashboardSessionSecret,
  );
  const rateLimit = dashboardLoginRateLimiter.consume(rateLimitKey);
  if (!rateLimit.allowed) {
    const response = dashboardErrorResponse(
      429,
      "RATE_LIMITED",
      "Authentication is temporarily unavailable.",
    );
    response.headers.set("Retry-After", String(rateLimit.retryAfterSeconds));
    return response;
  }

  const parsed = await readJsonObject(request);
  if (!parsed.success) {
    const status = parsed.reason === "too-large" ? 413 : 400;
    return dashboardErrorResponse(status, "INVALID_REQUEST", "Invalid login request.");
  }

  if (
    Object.keys(parsed.value).length !== 1 ||
    typeof parsed.value.password !== "string" ||
    Buffer.byteLength(parsed.value.password, "utf8") > 1024
  ) {
    return dashboardErrorResponse(400, "INVALID_REQUEST", "Invalid login request.");
  }

  if (!passwordMatches(parsed.value.password, config.dashboardPassword)) {
    return dashboardErrorResponse(401, "INVALID_CREDENTIALS", "Invalid credentials.");
  }

  dashboardLoginRateLimiter.reset(rateLimitKey);
  const response = NextResponse.json(
    { success: true },
    {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie",
      },
    },
  );
  setDashboardSessionCookie(response, config);
  return response;
}

export const GET = () =>
  dashboardErrorResponse(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
