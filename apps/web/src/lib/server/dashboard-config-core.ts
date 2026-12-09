export class DashboardConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DashboardConfigurationError";
  }
}

export interface DashboardServerConfig {
  dashboardPassword: string;
  dashboardSessionSecret: string;
  dashboardOrigin?: string;
  trustProxy: boolean;
  apiBaseUrl: string;
  apiAuthToken?: string;
}

function requiredValue(
  env: NodeJS.ProcessEnv,
  name: string,
): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new DashboardConfigurationError(`${name} is required`);
  }

  return value;
}

function parseOrigin(value: string, name: string, production: boolean): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DashboardConfigurationError(`${name} must be a valid origin`);
  }

  if (
    url.origin !== value ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.username !== "" ||
    url.password !== "" ||
    (production && url.protocol !== "https:")
  ) {
    throw new DashboardConfigurationError(`${name} must be an origin`);
  }

  return url.origin;
}

function parseApiBaseUrl(value: string, production: boolean): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DashboardConfigurationError(
      "TRAFIND_API_BASE_URL must be a valid URL",
    );
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.username !== "" ||
    url.password !== "" ||
    (production && url.protocol !== "https:")
  ) {
    throw new DashboardConfigurationError(
      "TRAFIND_API_BASE_URL must be an API origin",
    );
  }

  return url.origin;
}

export function parseDashboardServerConfig(
  env: NodeJS.ProcessEnv,
): DashboardServerConfig {
  const production = env.NODE_ENV === "production";
  const dashboardPassword = requiredValue(env, "DASHBOARD_PASSWORD");
  if (
    Buffer.byteLength(dashboardPassword, "utf8") < 12 ||
    Buffer.byteLength(dashboardPassword, "utf8") > 1024
  ) {
    throw new DashboardConfigurationError(
      "DASHBOARD_PASSWORD must be between 12 and 1024 bytes",
    );
  }

  const dashboardSessionSecret = requiredValue(
    env,
    "DASHBOARD_SESSION_SECRET",
  );
  if (Buffer.byteLength(dashboardSessionSecret, "utf8") < 32) {
    throw new DashboardConfigurationError(
      "DASHBOARD_SESSION_SECRET must be at least 32 bytes",
    );
  }

  const rawApiBaseUrl = env.TRAFIND_API_BASE_URL ??
    (production ? undefined : "http://localhost:4000");
  if (!rawApiBaseUrl) {
    throw new DashboardConfigurationError(
      "TRAFIND_API_BASE_URL is required in production",
    );
  }

  const apiAuthToken = env.API_AUTH_TOKEN?.trim() || undefined;
  if (production && !apiAuthToken) {
    throw new DashboardConfigurationError(
      "API_AUTH_TOKEN is required in production",
    );
  }

  const rawDashboardOrigin = env.DASHBOARD_ORIGIN;
  if (production && !rawDashboardOrigin) {
    throw new DashboardConfigurationError(
      "DASHBOARD_ORIGIN is required in production",
    );
  }

  const rawTrustProxy = env.DASHBOARD_TRUST_PROXY;
  if (rawTrustProxy !== undefined && rawTrustProxy !== "true" && rawTrustProxy !== "false") {
    throw new DashboardConfigurationError(
      "DASHBOARD_TRUST_PROXY must be true or false",
    );
  }

  return {
    dashboardPassword,
    dashboardSessionSecret,
    dashboardOrigin: rawDashboardOrigin
      ? parseOrigin(rawDashboardOrigin, "DASHBOARD_ORIGIN", production)
      : undefined,
    trustProxy: rawTrustProxy === "true",
    apiBaseUrl: parseApiBaseUrl(rawApiBaseUrl, production),
    apiAuthToken,
  };
}
