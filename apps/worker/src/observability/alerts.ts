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
}

export type AlertTarget =
  | { kind: "telegram"; botToken: string; chatId: string }
  | { kind: "discord" | "slack" | "generic"; url: string };

export interface Alerter {
  readonly enabled: boolean;
  send(alert: Alert): Promise<void>;
}

export interface AlerterOptions {
  target?: AlertTarget;
  logger: Logger;
  fetch?: typeof fetch;
  now?: () => number;
  dedupeWindowMs?: number;
  timeoutMs?: number;
}

const DEFAULT_DEDUPE_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 5_000;
const SEVERITY_ICON: Record<AlertSeverity, string> = {
  info: "ℹ️",
  warning: "⚠️",
  critical: "🚨",
};

export function formatAlertText(alert: Alert, service = "trafind-worker"): string {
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
  // Chat APIs cap message size; keep well under Discord's 2,000 characters.
  return lines.join("\n").slice(0, 1900);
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
}: AlerterOptions): Alerter {
  const lastSentAt = new Map<string, number>();

  return {
    enabled: target !== undefined,

    async send(alert: Alert): Promise<void> {
      const logFields = { alertKey: alert.key, severity: alert.severity, ...alert.details };
      if (alert.severity === "critical") {
        logger.error(alert.title, logFields);
      } else if (alert.severity === "warning") {
        logger.warn(alert.title, logFields);
      } else {
        logger.info(alert.title, logFields);
      }

      if (!target) {
        return;
      }

      const currentTime = now();
      const previous = lastSentAt.get(alert.key);
      if (previous !== undefined && currentTime - previous < dedupeWindowMs) {
        logger.debug("Alert suppressed as duplicate", { alertKey: alert.key });
        return;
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
        if (!response.ok) {
          logger.warn("Alert delivery failed", {
            alertKey: alert.key,
            channel: target.kind,
            status: response.status,
          });
        }
      } catch (error) {
        logger.warn("Alert delivery failed", {
          alertKey: alert.key,
          channel: target.kind,
          // Only the error name: some fetch errors echo the URL, which holds secrets.
          reason: error instanceof Error ? error.name : "unknown",
        });
      }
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
