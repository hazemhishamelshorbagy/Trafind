import "server-only";

import { cookies } from "next/headers";
import { connection, type NextResponse } from "next/server";
import { getDashboardServerConfig } from "./dashboard-config";
import type { DashboardServerConfig } from "./dashboard-config-core";
import {
  createDashboardSessionToken,
  dashboardSessionCookieOptions,
  dashboardSessionLifetimeSeconds,
  verifyDashboardSessionToken,
} from "./session-crypto";

export const DASHBOARD_SESSION_COOKIE = "trafind-dashboard-session";

export async function hasDashboardSession(
  config?: DashboardServerConfig,
): Promise<boolean> {
  // The expiry check reads the clock, so it must never run in a prefetch.
  await connection();
  const cookieStore = await cookies();
  const token = cookieStore.get(DASHBOARD_SESSION_COOKIE)?.value;
  const resolvedConfig = config ?? getDashboardServerConfig();
  return verifyDashboardSessionToken(
    token,
    resolvedConfig.dashboardSessionSecret,
  );
}

export function setDashboardSessionCookie(
  response: NextResponse,
  config: DashboardServerConfig,
): void {
  response.cookies.set(
    DASHBOARD_SESSION_COOKIE,
    createDashboardSessionToken(config.dashboardSessionSecret),
    dashboardSessionCookieOptions(
      process.env.NODE_ENV === "production",
      dashboardSessionLifetimeSeconds,
    ),
  );
}

export function clearDashboardSessionCookie(
  response: NextResponse,
): void {
  response.cookies.set(
    DASHBOARD_SESSION_COOKIE,
    "",
    dashboardSessionCookieOptions(process.env.NODE_ENV === "production", 0),
  );
}
