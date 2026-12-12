/**
 * What: Process-wide logger and alerter for the worker, configured from env.
 * Why: One place to log and raise alerts without threading them through
 * every function signature.
 */
import { readTradingSymbols } from "@trafind/trading-core";

import { createAlerter, readAlertTarget } from "./alerts.js";
import { createLoggerFromEnv } from "./logger.js";
import { recordSentMessages } from "./sent-messages.js";

export const log = createLoggerFromEnv();

export const alerter = createAlerter({
  target: readAlertTarget(process.env),
  logger: log.child({ component: "alerts" }),
  // Every delivered message is stored for Lina's exposure audit. The database is loaded only
  // when a message is delivered, so modules that log do not need it.
  onDelivered: recordSentMessages(
    () => readTradingSymbols(process.env),
    async (record) => {
      const { saveSentMessage } = await import("@trafind/database");
      await saveSentMessage(record);
    },
  ),
});

export type { Alert, Alerter, AlertSeverity, DeliveredAlert } from "./alerts.js";
export type { Logger, LogFields } from "./logger.js";
