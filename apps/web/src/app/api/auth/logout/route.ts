import { NextResponse } from "next/server";
import { getDashboardServerConfig } from "@/lib/server/dashboard-config";
import { DashboardConfigurationError } from "@/lib/server/dashboard-config-core";
import { dashboardErrorResponse } from "@/lib/server/dashboard-bff-core";
import { isExpectedRequestOrigin } from "@/lib/server/session-crypto";
import { clearDashboardSessionCookie } from "@/lib/server/dashboard-session";

export async function POST(request: Request): Promise<Response> {
  let config;
  try {
    config = getDashboardServerConfig();
  } catch (error) {
    if (error instanceof DashboardConfigurationError) {
      return dashboardErrorResponse(
        503,
        "DASHBOARD_CONFIGURATION",
        "Dashboard authentication is not configured.",
      );
    }
    throw error;
  }

  const expectedOrigin = config.dashboardOrigin ?? new URL(request.url).origin;
  if (!isExpectedRequestOrigin(request, expectedOrigin)) {
    return dashboardErrorResponse(403, "FORBIDDEN", "Request origin is not allowed.");
  }

  const response = NextResponse.json(
    { success: true },
    {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie",
      },
    },
  );
  clearDashboardSessionCookie(response);
  return response;
}

export const GET = () =>
  dashboardErrorResponse(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
