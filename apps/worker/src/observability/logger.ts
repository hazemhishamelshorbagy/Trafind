/**
 * What: Minimal structured logger for the worker.
 * Why: JSON lines in production can be searched and alerted on; readable
 * lines in development. No dependency, and safe to call from anywhere.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;
export type LogFormat = "json" | "pretty";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

export interface LoggerOptions {
  format?: LogFormat;
  minLevel?: LogLevel;
  bindings?: LogFields;
  write?: (level: LogLevel, line: string) => void;
  now?: () => Date;
}

/** Errors serialize to {} in JSON; expand them so causes and stacks survive. */
function serializeValue(value: unknown, depth = 0): unknown {
  if (value instanceof Error) {
    const serialized: LogFields = {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
    if (value instanceof AggregateError && depth < 3) {
      serialized.errors = value.errors.map((inner) => serializeValue(inner, depth + 1));
    }
    if (value.cause !== undefined && depth < 3) {
      serialized.cause = serializeValue(value.cause, depth + 1);
    }
    return serialized;
  }
  return value;
}

function serializeFields(fields: LogFields): LogFields {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, serializeValue(value)]),
  );
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, (_key, inner) =>
      typeof inner === "bigint" ? inner.toString() : inner,
    );
  } catch {
    return JSON.stringify(String(value));
  }
}

function defaultWrite(level: LogLevel, line: string): void {
  if (level === "error" || level === "warn") {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const format = options.format ?? "pretty";
  const minLevel = options.minLevel ?? "info";
  const bindings = options.bindings ?? {};
  const write = options.write ?? defaultWrite;
  const now = options.now ?? (() => new Date());

  function log(level: LogLevel, message: string, fields: LogFields = {}): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel]) {
      return;
    }

    const merged = serializeFields({ ...bindings, ...fields });
    const time = now().toISOString();

    if (format === "json") {
      write(level, safeStringify({ time, level, msg: message, ...merged }));
      return;
    }

    const extras = Object.entries(merged)
      .map(([key, value]) =>
        `${key}=${typeof value === "string" ? value : safeStringify(value)}`,
      )
      .join(" ");
    write(
      level,
      `${time} ${level.toUpperCase().padEnd(5)} ${message}${extras ? ` ${extras}` : ""}`,
    );
  }

  return {
    debug: (message, fields) => log("debug", message, fields),
    info: (message, fields) => log("info", message, fields),
    warn: (message, fields) => log("warn", message, fields),
    error: (message, fields) => log("error", message, fields),
    child: (childBindings) =>
      createLogger({ ...options, bindings: { ...bindings, ...childBindings } }),
  };
}

function isLogLevel(value: string | undefined): value is LogLevel {
  return value !== undefined && value in LEVEL_ORDER;
}

/** LOG_FORMAT=json|pretty (default: json in production), LOG_LEVEL=debug|info|warn|error. */
export function createLoggerFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Logger {
  const format: LogFormat =
    env.LOG_FORMAT === "json" || env.LOG_FORMAT === "pretty"
      ? env.LOG_FORMAT
      : env.NODE_ENV === "production"
        ? "json"
        : "pretty";
  const minLevel = isLogLevel(env.LOG_LEVEL) ? env.LOG_LEVEL : "info";
  return createLogger({ format, minLevel, bindings: { service: "worker" } });
}
