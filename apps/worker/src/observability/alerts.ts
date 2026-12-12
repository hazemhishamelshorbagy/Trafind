/**
 * What: Sends operational alerts to a chat webhook (Telegram, Discord, Slack,
 * or any JSON endpoint).
 * Why: Data gaps, failed cycles, and risk-limit breaches need a human's
 * attention even when nobody is watching the logs.
 *
 * Alerting never throws and never logs the webhook URL or bot token. Repeated
 * alerts with the same key are suppressed for a window so a persistent
 * failure doesn't flood the channel.
 */
import type { Logger } from "./logger.js";

export type AlertSeverity = "info" | "warning" | "critical";

export interface Alert {
  /** Stable identity used for de-duplication, e.g. "history-incomplete:SOLUSDT". */
  key: string;
  severity: AlertSeverity;
  title: string;
  details?: Record<string, unknown>;
  /** Sent as it is in place of the title and details, for messages meant to be read daily. */
  message?: string;
}

export type AlertTarget =
  | { kind: "telegram"; botToken: string; chatId: string }
  | { kind: "discord" | "slack" | "generic"; url: string };

export interface Alerter {
  readonly enabled: boolean;
  /** Resolves to whether this call delivered the alert. It never rejects. */
  send(alert: Alert): Promise<boolean>;
}

export interface AlerterOptions {
  target?: AlertTarget;
  logger: Logger;
  fetch?: typeof fetch;
  now?: () => number;
  dedupeWindowMs?: number;
  timeoutMs?: number;
  /**
   * Called after each delivered message, to keep a record of what was shown. Its failure is
   * logged and never reaches the caller.
   */
  onDelivered?: (delivered: DeliveredAlert) => Promise<void>;
}

/** What was delivered, as the reader saw it. */
export interface DeliveredAlert {
  key: string;
  severity: AlertSeverity;
  channel: AlertTarget["kind"];
  text: string;
}

const DEFAULT_DEDUPE_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 5_000;
/** Chat APIs cap message size; keep well under Discord's 2,000 characters. */
const MAX_TEXT_LENGTH = 1900;
const SEVERITY_ICON: Record<AlertSeverity, string> = {
  info: "ℹ️",
  warning: "⚠️",
  critical: "🚨",
};

export function formatAlertText(alert: Alert, service = "trafind-worker"): string {
  if (alert.message !== undefined) {
    return alert.message.slice(0, MAX_TEXT_LENGTH);
  }
  const lines = [`${SEVERITY_ICON[alert.severity]} [${alert.severity.toUpperCase()}] ${alert.title}`];
  for (const [key, value] of Object.entries(alert.details ?? {})) {
    const rendered =
      value instanceof Error
        ? value.message
        : typeof value === "string"
          ? value
          : JSON.stringify(value);
    lines.push(`${key}: ${rendered}`);
  }
  lines.push(`service: ${service}`);
  return lines.join("\n").slice(0, MAX_TEXT_LENGTH);
}

function buildRequest(target: AlertTarget, alert: Alert): { url: string; body: unknown } {
  const text = formatAlertText(alert);
  switch (target.kind) {
    case "telegram":
      return {
        url: `https://api.telegram.org/bot${target.botToken}/sendMessage`,
        body: { chat_id: target.chatId, text, disable_web_page_preview: true },
      };
    case "discord":
      return { url: target.url, body: { content: text } };
    case "slack":
      return { url: target.url, body: { text } };
    case "generic":
      return {
        url: target.url,
        body: {
          key: alert.key,
          severity: alert.severity,
          title: alert.title,
          details: alert.details ?? {},
          text,
        },
      };
  }
}

export function createAlerter({
  target,
  logger,
  fetch: fetcher = fetch,
  now = Date.now,
  dedupeWindowMs = DEFAULT_DEDUPE_WINDOW_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  onDelivered,
}: AlerterOptions): Alerter {
  const lastSentAt = new Map<string, number>();

  return {
    enabled: target !== undefined,

    async send(alert: Alert): Promise<boolean> {
      const logFields = { alertKey: alert.key, severity: alert.severity, ...alert.details };
      if (alert.severity === "critical") {
        logger.error(alert.title, logFields);
      } else if (alert.severity === "warning") {
        logger.warn(alert.title, logFields);
      } else {
        logger.info(alert.title, logFields);
      }

      if (!target) {
        return false;
      }

      const currentTime = now();
      const previous = lastSentAt.get(alert.key);
      if (previous !== undefined && currentTime - previous < dedupeWindowMs) {
        logger.debug("Alert suppressed as duplicate", { alertKey: alert.key });
        return false;
      }
      lastSentAt.set(alert.key, currentTime);

      const { url, body } = buildRequest(target, alert);
      try {
        const response = await fetcher(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.ok) {
          if (onDelivered) {
            try {
              await onDelivered({ key: alert.key, severity: alert.severity, channel: target.kind, text: formatAlertText(alert) });
            } catch (error) {
              logger.warn("Delivered alert not recorded", {
                alertKey: alert.key,
                reason: error instanceof Error ? error.name : "unknown",
              });
            }
          }
          return true;
        }
        logger.warn("Alert delivery failed", {
          alertKey: alert.key,
          channel: target.kind,
          status: response.status,
        });
      } catch (error) {
        logger.warn("Alert delivery failed", {
          alertKey: alert.key,
          channel: target.kind,
          // Only the error name: some fetch errors echo the URL, which holds secrets.
          reason: error instanceof Error ? error.name : "unknown",
        });
      }
      // Nobody saw it, so the next alert with this key is not a repeat.
      lastSentAt.delete(alert.key);
      return false;
    },
  };
}

/**
 * ALERT_TELEGRAM_BOT_TOKEN + ALERT_TELEGRAM_CHAT_ID, or ALERT_WEBHOOK_URL with
 * ALERT_WEBHOOK_KIND=discord|slack|generic (default generic). Nothing set
 * disables delivery (alerts are still logged). Misconfiguration throws at
 * startup rather than silently dropping alerts.
 */
export function readAlertTarget(
  env: Readonly<Record<string, string | undefined>>,
): AlertTarget | undefined {
  const botToken = env.ALERT_TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.ALERT_TELEGRAM_CHAT_ID?.trim();
  const webhookUrl = env.ALERT_WEBHOOK_URL?.trim();

  if (botToken || chatId) {
    if (!botToken || !chatId) {
      throw new Error("ALERT_TELEGRAM_BOT_TOKEN and ALERT_TELEGRAM_CHAT_ID must be set together");
    }
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(botToken)) {
      throw new Error("ALERT_TELEGRAM_BOT_TOKEN is not a valid bot token");
    }
    return { kind: "telegram", botToken, chatId };
  }

  if (!webhookUrl) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(webhookUrl);
  } catch {
    throw new Error("ALERT_WEBHOOK_URL must be a valid URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("ALERT_WEBHOOK_URL must use https");
  }

  const kind = env.ALERT_WEBHOOK_KIND?.trim() || "generic";
  if (kind !== "discord" && kind !== "slack" && kind !== "generic") {
    throw new Error("ALERT_WEBHOOK_KIND must be discord, slack, or generic");
  }

  return { kind, url: parsed.toString() };
}
