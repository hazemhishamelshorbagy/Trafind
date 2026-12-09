import { getDashboardServerConfig } from "@/lib/server/dashboard-config";
import { DashboardConfigurationError } from "@/lib/server/dashboard-config-core";
import {
  dashboardErrorResponse,
  handleDashboardBffRequest,
} from "@/lib/server/dashboard-bff-core";
import { hasDashboardSession } from "@/lib/server/dashboard-session";

type RouteContext = {
  params: Promise<{ segments: string[] }>;
};

async function handle(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  let config;
  try {
    config = getDashboardServerConfig();
  } catch (error) {
    if (error instanceof DashboardConfigurationError) {
      return dashboardErrorResponse(
        503,
        "DASHBOARD_CONFIGURATION",
        "Dashboard services are not configured.",
      );
    }
    throw error;
  }

  const { segments } = await context.params;
  return handleDashboardBffRequest(
    request,
    segments,
    config,
    () => hasDashboardSession(config),
  );
}

export const GET = handle;
export const PATCH = handle;
export const POST = handle;

function methodNotAllowed(): Response {
  return dashboardErrorResponse(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
}

export const PUT = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
