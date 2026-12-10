/**
 * What: Loads `apps/worker/.env` into the process environment.
 * Why: Symbols, logging, and alerts are read while modules load, so the worker's
 * entry point imports this first. Variables that are already set win.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The same file from `src/config` and from `dist/config`. */
export const WORKER_ENV_PATH = fileURLToPath(new URL("../../.env", import.meta.url));

if (existsSync(WORKER_ENV_PATH)) {
  process.loadEnvFile(WORKER_ENV_PATH);
}
