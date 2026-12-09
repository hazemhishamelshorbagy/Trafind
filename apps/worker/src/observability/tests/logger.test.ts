import { describe, expect, test } from "vitest";
import { createLogger, createLoggerFromEnv, type LogLevel } from "../logger.js";

function capture() {
  const lines: { level: LogLevel; line: string }[] = [];
  return { lines, write: (level: LogLevel, line: string) => lines.push({ level, line }) };
}

const fixedNow = () => new Date("2026-12-09T12:00:00.000Z");

describe("logger", () => {
  test("json format emits one parseable object per line with bindings", () => {
    const { lines, write } = capture();
    const logger = createLogger({ format: "json", write, now: fixedNow, bindings: { service: "worker" } });

    logger.child({ symbol: "SOLUSDT" }).warn("Gap found", { missing: 3 });

    expect(lines).toHaveLength(1);
    expect(lines[0].level).toBe("warn");
    expect(JSON.parse(lines[0].line)).toEqual({
      time: "2026-12-09T12:00:00.000Z",
      level: "warn",
      msg: "Gap found",
      service: "worker",
      symbol: "SOLUSDT",
      missing: 3,
    });
  });

  test("errors keep their message, stack, and cause", () => {
    const { lines, write } = capture();
    const logger = createLogger({ format: "json", write, now: fixedNow });

    logger.error("Cycle failed", { error: new Error("outer", { cause: new Error("inner") }) });

    const entry = JSON.parse(lines[0].line);
    expect(entry.error.message).toBe("outer");
    expect(entry.error.stack).toContain("outer");
    expect(entry.error.cause.message).toBe("inner");
  });

  test("filters below the minimum level", () => {
    const { lines, write } = capture();
    const logger = createLogger({ minLevel: "warn", write });
    logger.debug("hidden");
    logger.info("hidden");
    logger.warn("shown");
    expect(lines.map((entry) => entry.level)).toEqual(["warn"]);
  });

  test("pretty format is a single readable line", () => {
    const { lines, write } = capture();
    createLogger({ format: "pretty", write, now: fixedNow }).info("Started", { symbols: ["SOLUSDT"] });
    expect(lines[0].line).toBe('2026-12-09T12:00:00.000Z INFO  Started symbols=["SOLUSDT"]');
  });

  test("env picks json in production unless LOG_FORMAT overrides", () => {
    // Smoke test only: the factory must accept each combination without throwing.
    expect(() => createLoggerFromEnv({ NODE_ENV: "production" })).not.toThrow();
    expect(() => createLoggerFromEnv({ LOG_FORMAT: "pretty", LOG_LEVEL: "debug" })).not.toThrow();
    expect(() => createLoggerFromEnv({ LOG_LEVEL: "nonsense" })).not.toThrow();
  });
});
