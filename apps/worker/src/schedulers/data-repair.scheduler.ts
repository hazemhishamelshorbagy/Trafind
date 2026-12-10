/**
 * What: Runs recurring worker tasks with overlap protection.
 * Why: Prevents concurrent executions and supports graceful shutdown.
 */
import { log as defaultLog, type Logger } from "../observability/index.js";

interface SchedulerOptions {
  intervalMs: number;
  task: () => Promise<void>;
  /** Called when a cycle throws; the scheduler keeps running either way. */
  onError?: (error: unknown) => void | Promise<unknown>;
  logger?: Logger;
}

export function startDataRepairScheduler({
  intervalMs,
  task,
  onError,
  logger = defaultLog.child({ component: "scheduler" }),
}: SchedulerOptions): () => Promise<void> {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error("Scheduler interval must be a positive number");
  }

  let isRunning = false;
  let isStopping = false;

  let currentTask: Promise<void> | undefined;
  let stopPromise: Promise<void> | undefined;

  async function execute(): Promise<void> {
    if (isStopping) {
      return;
    }

    if (isRunning) {
      logger.warn("Previous cycle is still running; skipping this tick");
      return;
    }

    isRunning = true;

    const taskPromise = (async () => {
      try {
        const startedAt = Date.now();
        logger.info("Cycle started");

        await task();

        logger.info("Cycle completed", { durationMs: Date.now() - startedAt });
      } catch (error) {
        logger.error("Cycle failed", { error });
        try {
          await onError?.(error);
        } catch (handlerError) {
          logger.error("Cycle error handler failed", { error: handlerError });
        }
      } finally {
        isRunning = false;
        currentTask = undefined;
      }
    })();

    currentTask = taskPromise;

    await taskPromise;
  }

  // Run the first cycle immediately.
  void execute();

  // Schedule subsequent cycles.
  const timer = setInterval(() => {
    void execute();
  }, intervalMs);

  async function stop(): Promise<void> {
    if (stopPromise) {
      return stopPromise;
    }

    isStopping = true;

    clearInterval(timer);

    logger.info("Stopping");

    stopPromise = (async () => {
      if (currentTask) {
        logger.info("Waiting for current cycle");

        await currentTask;
      }

      logger.info("Stopped");
    })();

    return stopPromise;
  }

  return stop;
}