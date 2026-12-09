import "server-only";

import {
  parseDashboardServerConfig,
  type DashboardServerConfig,
} from "./dashboard-config-core";

export function getDashboardServerConfig(): DashboardServerConfig {
  return parseDashboardServerConfig(process.env);
}
