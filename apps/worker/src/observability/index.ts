/**
 * What: Process-wide logger and alerter for the worker, configured from env.
 * Why: One place to log and raise alerts without threading them through
 * every function signature.
 */
import { createAlerter, readAlertTarget } from "./alerts.js";
import { createLoggerFromEnv } from "./logger.js";

export const log = createLoggerFromEnv();

export const alerter = createAlerter({
  target: readAlertTarget(process.env),
  logger: log.child({ component: "alerts" }),
});

export type { Alert, Alerter, AlertSeverity } from "./alerts.js";
export type { Logger, LogFields } from "./logger.js";
