/**
 * What: Where research files live: the repository root, committed results, cached trades.
 * Why: The study, compare and audit commands must agree on them wherever they are started.
 */
import { fileURLToPath } from "node:url";
import { join } from "node:path";

export const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
/** Committed: decisions, reports and locks. */
export const RESULTS_ROOT = join(REPO_ROOT, "apps/worker/research-results");
/** Not committed: trades and events, too large; their hashes are in the reports. */
export const CACHE_ROOT = join(REPO_ROOT, "apps/worker/.study-cache");
export const REGISTER_FILE = "apps/worker/src/research/candidates.ts";
/** Committed: batches of generated hypotheses, each registered before it runs. */
export const BATCHES_DIR = join(REPO_ROOT, "apps/worker/src/research/batches");
export const BATCHES_PATH = "apps/worker/src/research/batches";
